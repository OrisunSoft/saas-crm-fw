import React, { useState } from 'react';
import { useToast } from '../context/ToastContext';
import { errorMessage } from '../lib/api';
import { Stage } from '../lib/crm';
import { t } from '../lib/i18n';

/**
 * Kanban board. Cards move by dragging, or with the list on each card,
 * which also works on a phone and with the keyboard.
 */
export function Board<Item extends { id: number }>({
  stages, items, setItems, stageField, save, total, canMove, title, onOpen, children,
}: {
  stages: Stage[];
  items: Item[];
  setItems: React.Dispatch<React.SetStateAction<Item[]>>;
  /** The field of an item that holds its stage. */
  stageField: keyof Item;
  save: (id: number, stage: string) => Promise<unknown>;
  /** Small text under the column name, for example the money in it. */
  total?: (items: Item[]) => string;
  canMove: boolean;
  /** Name of a card, for screen readers. */
  title: (item: Item) => string;
  onOpen?: (item: Item) => void;
  children: (item: Item) => React.ReactNode;
}) {
  const { toast } = useToast();
  const [dragged, setDragged] = useState<number | null>(null);
  const [over, setOver] = useState<string | null>(null);

  const move = async (id: number, stage: string) => {
    const before = items.find((item) => item.id === id)?.[stageField];
    if (before === undefined || before === stage) return;
    const place = (value: unknown) =>
      setItems((all) => all.map((item) => (item.id === id ? { ...item, [stageField]: value } : item)));
    place(stage);
    try {
      await save(id, stage);
    } catch (err) {
      place(before);
      toast(errorMessage(err, t('Could not move the card')), 'error');
    }
  };

  return (
    <div className="flex snap-x gap-3 overflow-x-auto pb-4">
      {stages.map((stage) => {
        const list = items.filter((item) => item[stageField] === stage.key);
        return (
          <section
            key={stage.key}
            aria-label={stage.label}
            onDragOver={(e) => {
              if (dragged === null) return;
              e.preventDefault();
              setOver(stage.key);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (dragged !== null) move(dragged, stage.key);
              setOver(null);
            }}
            className={`flex max-h-[70vh] w-72 max-w-[85vw] shrink-0 snap-start flex-col rounded-2xl transition-colors ${
              over === stage.key ? 'bg-slate-200 ring-2 ring-slate-900' : 'bg-slate-100'
            }`}
          >
            <header className="px-3 pb-2 pt-3 text-xs">
              <div className="flex items-center gap-2 font-semibold">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: stage.color }} />
                <h2 className="flex-1">{stage.label}</h2>
                <span className="rounded-full bg-white px-2 py-0.5 tabular-nums">{list.length}</span>
              </div>
              {total && <p className="mt-0.5 pl-[1.125rem] text-slate-600">{total(list)}</p>}
            </header>
            <div className="flex-1 space-y-2 overflow-y-auto px-3 pb-3">
              {list.map((item) => (
                <article
                  key={item.id}
                  draggable={canMove}
                  onDragStart={(e) => {
                    // Firefox starts a drag only when it carries some data.
                    e.dataTransfer.setData('text/plain', title(item));
                    e.dataTransfer.effectAllowed = 'move';
                    setDragged(item.id);
                  }}
                  onDragEnd={() => {
                    setDragged(null);
                    setOver(null);
                  }}
                  className={`rise rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-sm transition-shadow hover:shadow-md ${
                    canMove ? 'cursor-grab active:cursor-grabbing' : ''
                  } ${dragged === item.id ? 'opacity-40' : ''}`}
                >
                  {onOpen ? (
                    <button
                      type="button"
                      onClick={() => onOpen(item)}
                      className="mb-1 block w-full text-left font-semibold hover:underline"
                    >
                      {title(item)}
                    </button>
                  ) : (
                    <h3 className="mb-1 font-semibold">{title(item)}</h3>
                  )}
                  {children(item)}
                  {canMove && (
                    <select
                      aria-label={t('Move {name} to', { name: title(item) })}
                      value={stage.key}
                      onChange={(e) => move(item.id, e.target.value)}
                      className="mt-2 w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-slate-700"
                    >
                      {stages.map((s) => (
                        <option key={s.key} value={s.key}>{s.label}</option>
                      ))}
                    </select>
                  )}
                </article>
              ))}
              {list.length === 0 && (
                <p className="rounded-xl border border-dashed border-slate-300 py-6 text-center text-xs text-slate-500">
                  {canMove ? t('Drop a card here') : t('Empty')}
                </p>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
