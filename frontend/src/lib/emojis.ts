/** Emojis of the chat, sorted by the icon on their tab. */
export const EMOJIS: Record<string, string> = {
  '😀':
    '😀 😃 😄 😁 😆 😅 😂 🤣 😊 😇 🙂 🙃 😉 😌 😍 🥰 😘 😋 😛 😜 🤪 🤨 🧐 🤓 😎 🥳 😏 😒 😞 😔 😟 😕 🙁 😣 😖 ' +
    '😫 😩 🥺 😢 😭 😤 😠 😡 🤯 😳 🥵 🥶 😱 😨 😰 😥 😓 🤗 🤔 🤭 🤫 😶 😐 😬 🙄 😯 😴 🤤 😷 🤒 🤕 🤢 🤧',
  '👍':
    '👍 👎 👌 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ ✋ 🤚 🖐️ 👋 ✊ 👊 👏 🙌 👐 🤲 🙏 🤝 💪 ✍️ 👀 🙋 🙋‍♂️ 🙋‍♀️ 🙆 🙅 ' +
    '🤷 🤷‍♂️ 🤷‍♀️ 🤦 🤦‍♂️ 🤦‍♀️ 👨‍💼 👩‍💼 👨‍🔧 👩‍🔧 👨‍💻 👩‍💻 👷 👮 👨‍👩‍👧 🏃 🚶 💃 🕺',
  '❤️': '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 💔 💕 💖 💗 💯 💥 💫 💦 🔥 ✨ ⭐ 🌟 🎉 🎊 🎁 🎂 🏆 🥇 🏅 🎯 🎈 🪔 🌈 ☀️ 🌧️ ⛅ 🌙',
  '💼':
    '💼 📁 📂 📅 📆 📈 📉 📊 📋 📌 📎 ✏️ 📝 📄 📑 📚 🔍 🔒 🔑 💡 🔔 📢 📞 📱 💻 🖥️ 🖨️ 📷 ✉️ 📧 📦 🏭 🏢 🏠 🔧 🔨 ⚙️ 🧰 ' +
    '💰 💵 💳 🧾 ⏰ ⏳ 🚚 🚗 🏍️ 🚌 ✈️ 🚨',
  '🍛': '🍛 🍲 🍚 🥘 🫓 🥗 🍕 🍔 🍟 🌮 🥪 🍜 🍎 🍌 🥭 🍇 🍉 🥥 🌶️ 🍪 🍩 🍰 🍫 🍬 🍦 ☕ 🍵 🥤 🧃 🥛 💧 🍽️',
  '✅': '✅ ❌ ❗ ❓ ⚠️ ⛔ 🚫 ✔️ ➕ ➖ ➡️ ⬅️ ⬆️ ⬇️ 🔄 🔴 🟠 🟡 🟢 🔵 ⚫ ⚪ 🆗 🆕 🆘 1️⃣ 2️⃣ 3️⃣ 4️⃣ 5️⃣ 🇮🇳',
};

const RECENT_KEY = 'nexus_recent_emojis';

export const recentEmojis = (): string[] => (localStorage.getItem(RECENT_KEY) ?? '').split(' ').filter(Boolean);

export function rememberEmoji(emoji: string) {
  const recent = [emoji, ...recentEmojis().filter((e) => e !== emoji)].slice(0, 24);
  localStorage.setItem(RECENT_KEY, recent.join(' '));
}

const EMOJI_TEXT = /^[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u200d\ufe0f\s]+$/u;

/** One to three emojis and nothing else are shown large. A family counts as one. */
export const isOnlyEmojis = (text: string) =>
  EMOJI_TEXT.test(text) && [...new Intl.Segmenter().segment(text.replace(/\s/g, ''))].length <= 3;
