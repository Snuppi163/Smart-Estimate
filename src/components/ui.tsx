import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { Inbox, X } from 'lucide-react';

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><span className="tile-icon"><Inbox size={21} /></span><strong>{title}</strong>{children && <p>{children}</p>}</div>;
}

export function Pill({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'green' | 'amber' | 'blue' }) {
  return <span className={'pill ' + tone}>{children}</span>;
}

export function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog className="dialog" ref={dialog} onCancel={event => { event.preventDefault(); close(); }} aria-labelledby="dialog-title">
    <div className="dialog-head"><h2 id="dialog-title">{title}</h2><button type="button" className="icon-button" onClick={close} aria-label="Закрыть окно"><X size={21} /></button></div>
    {children}
  </dialog>;
}
