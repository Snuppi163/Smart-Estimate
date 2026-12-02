import { useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, Bell, Calculator, ChevronRight, CircleCheck, Clock3, Database, FileUp, LayoutDashboard, Menu, Moon, Plus, SearchCheck, Sparkles, Store, Sun, X } from 'lucide-react';
import { Assistant, Estimate, History, Matches } from './components/workbench';
import { EstimateForm, ImportForm, NeedForm, OfferForm, SupplierForm } from './components/forms';
import { Overview } from './components/overview';
import { Prices } from './components/prices';
import { Modal } from './components/ui';
import { demoWorkspace } from './domain/demo';
import { findIssues, optimize } from './domain/estimate';
import { comparisons } from './domain/matching';
import { emptyWorkspace, limits } from './domain/model';
import type { Need, Offer, Supplier, Workspace } from './domain/model';
import { addSnapshot, loadState, persist } from './domain/storage';
import { download } from './io/download';
import type { ImportMode, parseTable } from './io/import';

const pages = {
  overview: { name: 'Обзор', title: 'Обзор закупки', subtitle: 'Сравнивайте предложения и проверяйте стоимость закупки.', icon: LayoutDashboard },
  prices: { name: 'Прайс-листы', title: 'Прайс-листы', subtitle: 'Источники цен, условия поставки и результаты импорта.', icon: Store },
  matches: { name: 'Сопоставление', title: 'Сопоставление', subtitle: 'Сверяйте артикулы и названия и подтверждайте спорные варианты.', icon: SearchCheck },
  estimate: { name: 'Смета', title: 'Смета', subtitle: 'Управляйте позициями, условиями заказа и итоговой стоимостью.', icon: Calculator },
  history: { name: 'История', title: 'История расчётов', subtitle: 'Возвращайтесь к сохранённым версиям смет.', icon: Clock3 },
  assistant: { name: 'Ассистент', title: 'Ассистент проверки', subtitle: 'Разберите расхождения и узнайте, какие данные требуют уточнения.', icon: Sparkles },
} as const;

type View = keyof typeof pages;
type Dialog = { kind: 'new' } | { kind: 'settings' } | { kind: 'import'; mode: ImportMode } |
  { kind: 'supplier'; value?: Supplier } | { kind: 'need'; value?: Need } | { kind: 'offer'; value?: Offer; supplierId?: string };
type Notice = { text: string; error?: boolean };

function currentView(): View {
  const view = window.location.hash.slice(1);
  return Object.hasOwn(pages, view) ? view as View : 'overview';
}

function storeTheme() {
  try { return localStorage.getItem('smart-estimate-theme') === 'dark' ? 'dark' : 'light'; }
  catch { return 'light'; }
}

export function App() {
  const [state, setState] = useState(() => loadState({ getItem: key => localStorage.getItem(key) }));
  const { workspace, history } = state;
  const [view, setView] = useState<View>(currentView);
  const [theme, setTheme] = useState<'dark' | 'light'>(storeTheme);
  const [navOpen, setNavOpen] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [notice, setNotice] = useState<Notice>();
  const [storageError, setStorageError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [focusNeed, setFocusNeed] = useState<string>();
  const [focusRevision, setFocusRevision] = useState(0);
  const exporting = useRef(false);

  const rows = useMemo(() => comparisons(workspace), [workspace]);
  const plan = useMemo(() => optimize(workspace, rows), [workspace, rows]);
  const findings = useMemo(() => findIssues(workspace, plan), [workspace, plan]);
  const warnCount = findings.filter(item => item.severity === 'warning').length;
  const page = pages[view];

  useEffect(() => {
    function sync() { setView(currentView()); setNavOpen(false); window.scrollTo(0, 0); }
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('smart-estimate-theme', theme); } catch { /* Theme remains usable for the session. */ }
  }, [theme]);
  useEffect(() => {
    try { persist(localStorage, workspace, history); setStorageError(false); }
    catch { setStorageError(true); }
  }, [workspace, history]);
  useEffect(() => {
    if (!notice || notice.error) return;
    const timer = setTimeout(() => setNotice(undefined), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  function update(change: (previous: Workspace) => Workspace) {
    setState(previous => ({ ...previous, workspace: change(previous.workspace) }));
  }
  function navigate(target: View) {
    window.location.hash = target;
    setView(target);
    setNavOpen(false);
  }
  function goToMatch(need: string) {
    setFocusNeed(need);
    setFocusRevision(value => value + 1);
    navigate('matches');
  }
  function applyImport(result: ReturnType<typeof parseTable>, supplier: Supplier | null, label: string) {
    const accepted = result.needs.length + result.offers.length;
    const record = { id: crypto.randomUUID(), label, accepted, issues: result.issues.slice(0, 120), issueCount: result.issues.length };
    update(previous => ({ ...previous, suppliers: supplier ? [...previous.suppliers, supplier] : previous.suppliers,
      offers: [...previous.offers, ...result.offers], needs: [...previous.needs, ...result.needs], imports: [record, ...previous.imports].slice(0, 12) }));
    setDialog(null);
    navigate(result.needs.length ? 'estimate' : 'prices');
    setNotice({ text: 'Добавлено строк: ' + accepted + ', замечаний: ' + result.issues.length + '.' });
  }

  function saveSupplier(value: Supplier) {
    const existing = workspace.suppliers.some(item => item.id === value.id);
    if (!existing && workspace.suppliers.length >= limits.suppliers) throw new Error('Достигнут лимит поставщиков.');
    update(previous => ({ ...previous, suppliers: existing ? previous.suppliers.map(item => item.id === value.id ? value : item) : [...previous.suppliers, value] }));
    setDialog(null);
  }

  function saveOffer(value: Offer) {
    const existing = workspace.offers.find(item => item.id === value.id);
    if (!existing && workspace.offers.length >= limits.offers) throw new Error('Достигнут лимит предложений.');
    const changed = existing && (existing.sku !== value.sku || existing.name !== value.name || existing.unit !== value.unit || existing.supplierId !== value.supplierId);
    update(previous => ({
      ...previous, offers: existing ? previous.offers.map(item => item.id === value.id ? value : item) : [...previous.offers, value],
      selections: changed ? Object.fromEntries(Object.entries(previous.selections).filter(([, offer]) => offer !== value.id)) : previous.selections,
    }));
    setDialog(null);
  }

  function saveNeed(value: Need) {
    const existing = workspace.needs.find(item => item.id === value.id);
    if (!existing && workspace.needs.length >= limits.needs) throw new Error('Достигнут лимит позиций.');
    update(previous => {
      const selections = { ...previous.selections };
      if (existing && (existing.sku !== value.sku || existing.name !== value.name || existing.unit !== value.unit)) delete selections[value.id];
      return { ...previous, needs: existing ? previous.needs.map(item => item.id === value.id ? value : item) : [...previous.needs, value], selections };
    });
    setDialog(null);
  }

  function choose(need: string, offer: string | null) {
    update(previous => {
      const selections = { ...previous.selections };
      if (offer) selections[need] = offer;
      else delete selections[need];
      return { ...previous, selections };
    });
    setNotice({ text: offer ? 'Выбор зафиксирован. Итог пересчитан с учётом условий заказа.' : 'Автоматический подбор восстановлен.' });
  }

  async function exportFile(format: 'excel' | 'pdf') {
    if (exporting.current) return;
    exporting.current = true;
    setBusy(true);
    try {
      const exporter = await import('./io/export');
      const name = workspace.title.replace(/[^\p{L}\d -]+/gu, '').trim().slice(0, 75) || 'Смета';
      if (format === 'excel') {
        const data = await exporter.excelEstimate(workspace, plan);
        download(new Blob([Uint8Array.from(new Uint8Array(data))], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), name + '.xlsx');
      } else {
        const font = await fetch(import.meta.env.BASE_URL + 'fonts/estimate.ttf');
        if (!font.ok) throw new Error('Шрифт для PDF недоступен.');
        const bytes = await exporter.pdfEstimate(workspace, plan, await font.arrayBuffer());
        download(new Blob([Uint8Array.from(bytes)], { type: 'application/pdf' }), name + '.pdf');
      }
      setNotice({ text: 'Файл сметы готов.' });
    } catch (error) { setNotice({ text: error instanceof Error ? error.message : 'Не удалось выгрузить смету.', error: true }); }
    finally { setBusy(false); exporting.current = false; }
  }

  function openSnapshot(id: string) {
    const saved = history.find(entry => entry.id === id);
    if (saved && window.confirm('Открыть снимок? Текущий черновик будет заменён.')) {
      update(() => structuredClone(saved.workspace));
      navigate('estimate');
      setNotice({ text: 'Загружен сохранённый расчёт.' });
    }
  }

  function removeNeed(id: string) {
    if (!window.confirm('Удалить позицию из сметы?')) return;
    update(previous => {
      const selections = { ...previous.selections };
      delete selections[id];
      return { ...previous, needs: previous.needs.filter(item => item.id !== id), selections };
    });
  }

  const close = () => setDialog(null);
  const dialogTitle = dialog && (dialog.kind === 'new' ? 'Новая смета' : dialog.kind === 'settings' ? 'Условия сметы' :
    dialog.kind === 'import' ? 'Импорт данных' : dialog.kind === 'supplier' ? (dialog.value ? 'Изменить поставщика' : 'Добавить поставщика') :
    dialog.kind === 'need' ? (dialog.value ? 'Изменить позицию' : 'Добавить позицию') : (dialog.value ? 'Изменить цену' : 'Добавить цену'));

  return <>
    <a className="skip" href="#content" onClick={event => { event.preventDefault(); document.getElementById('content')?.focus(); }}>Перейти к содержимому</a>
    {navOpen && <button className="nav-scrim" type="button" aria-label="Закрыть навигацию" onClick={() => setNavOpen(false)} />}
    <aside className={'sidebar' + (navOpen ? ' open' : '')} id="sidebar">
      <a className="brand" href="#overview" onClick={() => setNavOpen(false)}><span className="brand-mark"><BarChart3 size={24} /></span><span>Smart Estimate<small>Управление закупками</small></span></a>
      <nav aria-label="Разделы сервиса">
        <div className="nav-caption">РАБОЧАЯ ОБЛАСТЬ</div>
        {(Object.keys(pages) as View[]).filter(item => item !== 'assistant').map(id => {
          const { icon: Icon, name } = pages[id];
          return <a className={'nav-item' + (view === id ? ' active' : '')} href={'#' + id} aria-current={view === id ? 'page' : undefined} key={id} onClick={() => setNavOpen(false)}><Icon size={19} /> {name}</a>;
        })}
        <div className="nav-caption second">КОНТРОЛЬ</div>
        <a className={'nav-item' + (view === 'assistant' ? ' active' : '')} href="#assistant" aria-current={view === 'assistant' ? 'page' : undefined} onClick={() => setNavOpen(false)}><Sparkles size={19} /> Ассистент</a>
      </nav>
      <div className="sidebar-foot"><Database size={17} /><div><strong>Локальное хранилище</strong><small>Сметы остаются в браузере</small></div></div>
    </aside>

    <div className="app-main">
      <header className="topbar"><div className="topbar-left">
        <button type="button" className="icon-button rail-toggle" aria-label={navOpen ? 'Закрыть меню' : 'Открыть меню'} aria-expanded={navOpen} aria-controls="sidebar" onClick={() => setNavOpen(!navOpen)}>{navOpen ? <X size={23} /> : <Menu size={23} />}</button>
        <span className="breadcrumb"><span>Рабочая область</span><ChevronRight size={14} /> <strong>{page.name}</strong></span>
      </div><div className="actions top-actions">
        <a href="#assistant" className="icon-button top-bell" title="Замечания к смете" aria-label={'Замечания к смете: ' + warnCount}><Bell size={18} />{warnCount > 0 && <i />}</a>
        <button type="button" className="icon-button" aria-label={theme === 'light' ? 'Тёмная тема' : 'Светлая тема'} title={theme === 'light' ? 'Тёмная тема' : 'Светлая тема'}
          onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>{theme === 'light' ? <Moon size={19} /> : <Sun size={19} />}</button>
      </div></header>

      <main id="content" className="content" tabIndex={-1}>
        <div className="page-head"><div><h1>{page.title}</h1><p>{page.subtitle}</p></div>
          <div className="actions"><button className="button secondary" type="button" onClick={() => setDialog({ kind: 'import', mode: view === 'estimate' || view === 'matches' ? 'needs' : 'price' })}><FileUp size={17} /> Импорт</button>
            <button className="button primary" type="button" onClick={() => setDialog({ kind: 'new' })}><Plus size={18} /> Новая смета</button></div>
        </div>
        {storageError && <p className="notice danger" role="alert">Браузер не сохранил черновик. Экспортируйте расчёт перед закрытием страницы.</p>}
        {view === 'overview' && <Overview workspace={workspace} plan={plan} comparisons={rows} findings={findings} />}
        {view === 'prices' && <Prices workspace={workspace} supplier={value => setDialog({ kind: 'supplier', value })} offer={(value, supplierId) => setDialog({ kind: 'offer', value, supplierId })}
          importFile={() => setDialog({ kind: 'import', mode: 'price' })}
          removeSupplier={id => { if (window.confirm('Удалить поставщика и все его цены?')) update(previous => ({ ...previous, suppliers: previous.suppliers.filter(item => item.id !== id), offers: previous.offers.filter(item => item.supplierId !== id) })); }}
          removeOffer={id => { if (window.confirm('Удалить предложение из прайса?')) update(previous => ({ ...previous, offers: previous.offers.filter(item => item.id !== id) })); }}
          loadDemo={() => { if (window.confirm('Загрузить демонстрационный сценарий вместо текущего черновика?')) { update(demoWorkspace); navigate('overview'); } }} />}
        {view === 'matches' && <Matches key={focusRevision} workspace={workspace} plan={plan} choose={choose} initial={focusNeed} />}
        {view === 'estimate' && <Estimate workspace={workspace} plan={plan} edit={value => setDialog({ kind: 'need', value })} match={goToMatch}
          remove={removeNeed} settings={() => setDialog({ kind: 'settings' })} download={format => void exportFile(format)} busy={busy}
          save={() => { setState(previous => ({ ...previous, history: addSnapshot(previous.history, previous.workspace) })); setNotice({ text: 'Снимок сметы сохранён в истории.' }); }} />}
        {view === 'history' && <History entries={history} open={openSnapshot} remove={id => {
          if (window.confirm('Удалить сохранённый снимок?')) setState(previous => ({ ...previous, history: previous.history.filter(entry => entry.id !== id) }));
        }} />}
        {view === 'assistant' && <Assistant findings={findings} goToMatch={goToMatch} />}
      </main>
    </div>

    {notice && <div role={notice.error ? 'alert' : 'status'} className={'toast' + (notice.error ? ' danger' : '')}>{!notice.error && <CircleCheck size={19} />}<span>{notice.text}</span>
      <button type="button" className="icon-button" aria-label="Закрыть уведомление" onClick={() => setNotice(undefined)}><X size={17} /></button></div>}
    {dialog && dialogTitle && <Modal title={dialogTitle} close={close}>
      {dialog.kind === 'import' && <ImportForm mode={dialog.mode} workspace={workspace} keep={applyImport} />}
      {dialog.kind === 'supplier' && <SupplierForm value={dialog.value} save={saveSupplier} />}
      {dialog.kind === 'need' && <NeedForm value={dialog.value} save={saveNeed} />}
      {dialog.kind === 'offer' && <OfferForm value={dialog.value} supplierId={dialog.supplierId} suppliers={workspace.suppliers} save={saveOffer} />}
      {(dialog.kind === 'new' || dialog.kind === 'settings') && <EstimateForm workspace={workspace} isNew={dialog.kind === 'new'} save={({ title, budget, singleSupplier, keep }) => {
        if (dialog.kind === 'new') {
          update(previous => ({ ...emptyWorkspace(), title, budget, singleSupplier, ...(keep ? { suppliers: previous.suppliers, offers: previous.offers, demo: previous.demo } : {}) }));
          navigate('estimate');
        } else update(previous => ({ ...previous, title, budget, singleSupplier }));
        close();
      }} />}
    </Modal>}
  </>;
}
