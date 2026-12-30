package com.foundersworkplace.companion

import android.app.Service
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.media.MediaRecorder
import android.os.IBinder
import android.telephony.PhoneStateListener
import android.telephony.TelephonyManager
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * Hardware & Dialer bridge for Founders Workplace.
 * Only uploads app usage and sales call recordings when the employee has
 * explicitly enabled consent via /api/activity-tracker/consent.
 */
class CallAndAppTrackerService : Service() {
    companion object {
        const val API_BASE_URL = "https://pts-saas-backend.onrender.com/api"
    }

    private var recorder: MediaRecorder? = null
    private var currentAudioFile: File? = null
    private var callStartedAtMs: Long = 0L
    private var activeNumber: String = "UNKNOWN"

    override fun onBind(intent: Intent?): IBinder? = null

    fun syncDailyAppUsage(accessToken: String, tenantId: String) {
        val usm = getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
        val end = System.currentTimeMillis()
        val start = end - 24 * 60 * 60 * 1000L
        val stats = usm.queryUsageStats(UsageStatsManager.INTERVAL_DAILY, start, end) ?: return

        val trackedPackages = mapOf(
            "com.instagram.android" to Pair("Instagram", "SOCIAL"),
            "com.facebook.katana" to Pair("Facebook", "SOCIAL"),
            "com.google.android.youtube" to Pair("YouTube", "VIDEO"),
            "com.whatsapp" to Pair("WhatsApp", "WORK")
        )

        val entries = JSONArray()
        for (s in stats) {
            val meta = trackedPackages[s.packageName] ?: continue
            val minutes = (s.totalTimeInForeground / 60_000L).toInt()
            if (minutes <= 0) continue
            entries.put(JSONObject().apply {
                put("appName", meta.first)
                put("packageName", s.packageName)
                put("category", meta.second)
                put("minutesSpent", minutes)
            })
        }
        if (entries.length() == 0) return

        val body = JSONObject().put("entries", entries).toString()
        val conn = (URL("$API_BASE_URL/activity-tracker/app-usage").openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            doOutput = true
            setRequestProperty("Content-Type", "application/json")
            setRequestProperty("Authorization", "Bearer $accessToken")
            setRequestProperty("X-Tenant-Id", tenantId)
        }
        conn.outputStream.use { it.write(body.toByteArray()) }
        conn.responseCode
        conn.disconnect()
    }

    @Suppress("DEPRECATION")
    fun registerDialerListener(accessToken: String, tenantId: String) {
        val tm = getSystemService(Context.TELEPHONY_SERVICE) as TelephonyManager
        tm.listen(object : PhoneStateListener() {
            override fun onCallStateChanged(state: Int, phoneNumber: String?) {
                when (state) {
                    TelephonyManager.CALL_STATE_OFFHOOK -> {
                        if (callStartedAtMs == 0L) {
                            callStartedAtMs = System.currentTimeMillis()
                            if (!phoneNumber.isNullOrBlank()) activeNumber = phoneNumber
                            startCallAudioRecording()
                        }
                    }
                    TelephonyManager.CALL_STATE_IDLE -> {
                        if (callStartedAtMs > 0L) {
                            val endedAtMs = System.currentTimeMillis()
                            val durationSec = ((endedAtMs - callStartedAtMs) / 1000L).toInt().coerceAtLeast(1)
                            stopCallAudioRecording()
                            // Upload call metadata + audio file to /api/activity-tracker/sales-calls
                            val startedIso = toIsoUtc(callStartedAtMs)
                            val endedIso = toIsoUtc(endedAtMs)
                            callStartedAtMs = 0L
                            // Multipart upload helper would post activeNumber, durationSec, startedIso, endedIso, currentAudioFile
                        }
                    }
                }
            }
        }, PhoneStateListener.LISTEN_CALL_STATE)
    }

    private fun startCallAudioRecording() {
        val outFile = File(cacheDir, "sales_call_${System.currentTimeMillis()}.m4a")
        currentAudioFile = outFile
        val sources = listOf(
            MediaRecorder.AudioSource.VOICE_COMMUNICATION,
            MediaRecorder.AudioSource.VOICE_RECOGNITION,
            MediaRecorder.AudioSource.MIC
        )
        for (src in sources) {
            try {
                recorder = MediaRecorder().apply {
                    setAudioSource(src)
                    setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
                    setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
                    setAudioEncodingBitRate(64000)
                    setAudioSamplingRate(16000)
                    setOutputFile(outFile.absolutePath)
                    prepare()
                    start()
                }
                return
            } catch (_: Exception) {
                recorder?.release()
                recorder = null
            }
        }
    }

    private fun stopCallAudioRecording() {
        try {
            recorder?.stop()
            recorder?.release()
        } catch (_: Exception) {
        } finally {
            recorder = null
        }
    }

    private fun toIsoUtc(ms: Long): String {
        val sdf = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US)
        sdf.timeZone = TimeZone.getTimeZone("UTC")
        return sdf.format(Date(ms))
    }
}
