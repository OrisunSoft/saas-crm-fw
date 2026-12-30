import React, { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { Board } from '../../components/Board';
import { HorizontalFunnel } from '../../components/charts';
import { Badge, Card, Modal, PageHeader } from '../../components/ui';
import { TASK_STAGES } from '../../lib/crm';
import { Kanban, List, Plus } from 'lucide-react';
import { t } from '../../lib/i18n';

interface Task {
  id: number;
  task_title: string;
  project_name: string;
  estimated_hours: string;
  actual_hours: string;
  due_date?: string | null;
  status: string;
}

export function CrmProjectsPage() {
  const { toast } = useToast();
  const { hasPermission } = useAuth();
  const [projects, setProjects] = useState<Record<string, unknown>[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [clients, setClients] = useState<Record<string, unknown>[]>([]);
  const [projOpen, setProjOpen] = useState(false);
  const [projForm, setProjForm] = useState({ clientId: '', projectName: '', budget: 0 });
  const [taskOpen, setTaskOpen] = useState(false);
  const [taskForm, setTaskForm] = useState({ projectId: '', taskTitle: '', estimatedHours: 4 });
  const [stageFilter, setStageFilter] = useState<string | null>(null);
  const [taskView, setTaskView] = useState<'board' | 'list'>('board');

  const load = async () => {
    const [projectList, taskList, clientList] = await Promise.all([
      api.get('/crm/projects'),
      api.get('/crm/tasks'),
      api.get('/crm/clients'),
    ]);
    setProjects(projectList.data);
    setTasks(taskList.data);
    setClients(clientList.data);
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('Projects & Tasks')}
        subtitle={t('Track delivery progress and compare estimated vs actual hours')}
        actions={
          <div className="flex gap-2">
            <button
              onClick={() => setTaskOpen(true)}
              className="px-3 py-2 border border-slate-200 bg-white rounded-lg text-xs font-medium"
            >
              {t('+ New Task')}
            </button>
            <button
              onClick={() => setProjOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 text-white rounded-lg text-xs font-medium"
            >
              <Plus className="w-4 h-4" /> {t('New Project')}
            </button>
          </div>
        }
      />

      <Card className="p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">Tasks Workflow Pipeline</h2>
            <p className="text-xs text-slate-500">
              Click any stage in the horizontal pipeline to filter tasks below
            </p>
          </div>
          {stageFilter && (
            <button
              onClick={() => setStageFilter(null)}
              className="text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              Show all stages
            </button>
          )}
        </div>
        <HorizontalFunnel
          title={t('Project Tasks')}
          selectedKey={stageFilter}
          onSelect={setStageFilter}
          stages={TASK_STAGES.slice(0, 4).map((st) => {
            const list = tasks.filter((tk) => tk.status === st.key);
            const est = list.reduce((sum, tk) => sum + Number(tk.estimated_hours || 0), 0);
            return {
              key: st.key,
              label: st.label,
              color: st.color,
              value: list.length,
              note: `${est}h planned`,
            };
          })}
        />
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {projects.map((p) => (
          <Card key={String(p.id)} className="p-4 text-xs space-y-3">
            <div className="flex justify-between items-start gap-2">
              <div>
                <h3 className="font-semibold text-sm text-slate-900">{String(p.project_name)}</h3>
                <p className="text-slate-500">{String(p.client_name)}</p>
              </div>
              <Badge variant="blue">{String(p.status)}</Badge>
            </div>
            <div>
              <div className="flex justify-between text-2xs text-slate-500 mb-1">
                <span>{t('Progress')}</span>
                <span>{String(p.progress)}%</span>
              </div>
              <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-slate-900 rounded-full"
                  style={{ width: `${Number(p.progress || 0)}%` }}
                />
              </div>
            </div>
          </Card>
        ))}
      </div>

      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold">{t('Project Tasks')}</h2>
        <div className="flex bg-white border border-slate-200 p-0.5 rounded-lg">
          <button
            type="button"
            onClick={() => setTaskView('board')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium ${
              taskView === 'board' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Kanban className="w-3.5 h-3.5" /> Board
          </button>
          <button
            type="button"
            onClick={() => setTaskView('list')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium ${
              taskView === 'list' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <List className="w-3.5 h-3.5" /> List
          </button>
        </div>
      </div>

      {taskView === 'board' ? (
        <Board
          stages={stageFilter ? TASK_STAGES.filter((s) => s.key === stageFilter) : TASK_STAGES}
          items={tasks}
          setItems={setTasks}
          stageField="status"
          save={(id, status) => api.patch(`/crm/tasks/${id}`, { status })}
          canMove={hasPermission('crm.manage')}
          title={(task) => task.task_title}
        >
          {(task) => (
            <>
              <p className="text-slate-500">{task.project_name}</p>
              <p className="mt-2">
                {t('Planned {planned} h, used {used} h', {
                  planned: Number(task.estimated_hours),
                  used: Number(task.actual_hours),
                })}
              </p>
            </>
          )}
        </Board>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-2xs">
                  <th className="px-4 py-3">Task</th>
                  <th className="px-4 py-3">Project</th>
                  <th className="px-4 py-3">Due Date</th>
                  <th className="px-4 py-3">Planned / Used</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(stageFilter ? tasks.filter((tk) => tk.status === stageFilter) : tasks).map((tk) => (
                  <tr key={tk.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium text-slate-900">{tk.task_title}</td>
                    <td className="px-4 py-3 text-slate-500">{tk.project_name}</td>
                    <td className="px-4 py-3 font-mono text-slate-500">
                      {tk.due_date ? String(tk.due_date).slice(0, 10) : '—'}
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {Number(tk.estimated_hours)}h / {Number(tk.actual_hours)}h
                    </td>
                    <td className="px-4 py-3">
                      {hasPermission('crm.manage') ? (
                        <select
                          value={tk.status}
                          onChange={async (e) => {
                            const nextStatus = e.target.value;
                            await api.patch(`/crm/tasks/${tk.id}`, { status: nextStatus });
                            setTasks((prev) =>
                              prev.map((x) => (x.id === tk.id ? { ...x, status: nextStatus } : x))
                            );
                            toast('Task status updated', 'success');
                          }}
                          className="border border-slate-200 rounded-md px-2 py-1 bg-white text-xs"
                        >
                          {TASK_STAGES.map((st) => (
                            <option key={st.key} value={st.key}>
                              {st.label}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <Badge>{tk.status}</Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal open={projOpen} onClose={() => setProjOpen(false)} title={t('Create Project')}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await api.post('/crm/projects', {
              ...projForm,
              clientId: Number(projForm.clientId),
            });
            toast(t('Project created'), 'success');
            setProjOpen(false);
            load();
          }}
          className="space-y-3 text-xs"
        >
          <select
            required
            value={projForm.clientId}
            onChange={(e) => setProjForm({ ...projForm, clientId: e.target.value })}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          >
            <option value="">{t('Select Client...')}</option>
            {clients.map((c) => (
              <option key={String(c.id)} value={String(c.id)}>
                {String(c.company_name)}
              </option>
            ))}
          </select>
          <input
            required
            value={projForm.projectName}
            onChange={(e) => setProjForm({ ...projForm, projectName: e.target.value })}
            placeholder={t('Project Name')}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setProjOpen(false)} className="px-3 py-2 border border-slate-200 rounded-lg">
              {t('Cancel')}
            </button>
            <button type="submit" className="px-4 py-2 bg-slate-900 text-white rounded-lg font-medium">
              {t('Create')}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={taskOpen} onClose={() => setTaskOpen(false)} title={t('Create Task')}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await api.post('/crm/tasks', {
              ...taskForm,
              projectId: Number(taskForm.projectId),
            });
            toast(t('Task created'), 'success');
            setTaskOpen(false);
            load();
          }}
          className="space-y-3 text-xs"
        >
          <select
            required
            value={taskForm.projectId}
            onChange={(e) => setTaskForm({ ...taskForm, projectId: e.target.value })}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          >
            <option value="">{t('Select Project...')}</option>
            {projects.map((p) => (
              <option key={String(p.id)} value={String(p.id)}>
                {String(p.project_name)}
              </option>
            ))}
          </select>
          <input
            required
            value={taskForm.taskTitle}
            onChange={(e) => setTaskForm({ ...taskForm, taskTitle: e.target.value })}
            placeholder={t('Task Title')}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          />
          <input
            type="number"
            value={taskForm.estimatedHours}
            onChange={(e) => setTaskForm({ ...taskForm, estimatedHours: Number(e.target.value) })}
            placeholder={t('Estimated Hours')}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setTaskOpen(false)} className="px-3 py-2 border border-slate-200 rounded-lg">
              {t('Cancel')}
            </button>
            <button type="submit" className="px-4 py-2 bg-slate-900 text-white rounded-lg font-medium">
              {t('Create')}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
