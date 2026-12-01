import { useMemo, useState } from 'react';
import type { Dictionaries, Game } from '../core/types';
import type { AdminState } from './model';
import { Choice, Field, Toggle, dictionaryOptions } from './fields';
import { columns, exportSheet, previewSheet, readSheet, type Sheet, type SheetMapping } from './sheets';

const importColumns = columns.filter(column => column !== 'priority');

export function Transfer({ draft, dict, games, selected, change }: {
  draft: AdminState; dict: Dictionaries; games: Game[]; selected: Set<string>; change: (next: AdminState) => void;
}) {
  const [sheet, setSheet] = useState<Sheet>();
  const [mapping, map] = useState<SheetMapping>({});
  const [clear, blind] = useState(false);
  const [message, report] = useState('');
  const [error, fail] = useState('');
  const [operation, setOperation] = useState('add-games');
  const [value, setValue] = useState('');
  const chosen = games.filter(g => selected.has(g.id));
  const addOnly = operation === 'add-games';
  const importing = addOnly || operation === 'import-games';
  const results = useMemo(() => importing && sheet ? previewSheet(sheet, mapping, games, dict, clear && !addOnly, addOnly) : [],
    [importing, sheet, mapping, games, dict, clear, addOnly]);
  const valid = results.flatMap(row => row.game && !row.errors.length ? [row.game] : []);
  const stage = (rows: Game[]) => change({ ...draft, games: { ...draft.games, ...Object.fromEntries(rows.map(g => [g.id, g])) } });
  const handle = async (action: () => Promise<void>) => {
    fail('');
    try { await action(); } catch (e) { fail(e instanceof Error ? e.message : String(e)); }
  };
  const bulk = () => {
    const changeList = (values: string[], add: boolean) => add ? [...new Set([...values, value])] : values.filter(v => v !== value);
    const rows = chosen.map(g => {
      const game = { ...g, url: g.url || undefined, cover: g.cover || undefined };
      switch (operation) {
        case 'exclude': return { ...game, excluded: true };
        case 'include': return { ...game, excluded: false };
        case 'genre-add': return { ...game, genres: changeList(g.genres, true) };
        case 'genre-remove': return { ...game, genres: changeList(g.genres, false) };
        case 'platform-add': return { ...game, platforms: changeList(g.platforms, true) };
        case 'platform-remove': return { ...game, platforms: changeList(g.platforms, false) };
        default: return game;
      }
    });
    if (!confirm('Изменить выбранные записи (' + rows.length + ')?')) return;
    stage(rows); report('Массовое изменение: ' + rows.length + ' игр в черновике.');
  };
  return <div className="adm-form">
    <h2>Импорт и экспорт</h2>
    <h3>Массовое редактирование</h3>
    {!importing && <p>Выбрано во вкладке «Игры»: {chosen.length}</p>}
    <div className="adm-row">
      <Choice label="Операция" value={operation} change={v => { setOperation(v); setValue(''); }} options={[
        ['add-games', 'Добавить игры'], ['import-games', 'Импортировать с обновлением'],
        ['exclude', 'Исключить'], ['include', 'Включить'],
        ['genre-add', 'Добавить жанр'], ['genre-remove', 'Удалить жанр'], ['platform-add', 'Добавить платформу'], ['platform-remove', 'Удалить платформу'],
      ].map(([id, label]) => ({ id, label }))} />
      {!importing && !['include', 'exclude'].includes(operation) && <Choice label="Значение" value={value} change={setValue} empty="Выберите"
        options={dictionaryOptions(operation.startsWith('genre') ? dict.genres : dict.platforms)} />}
      {!importing && <button className="adm-extra" disabled={!chosen.length || (!value && !['include', 'exclude'].includes(operation))}
        onClick={bulk}>Применить к выбранным</button>}
    </div>
    {importing && <>
      {addOnly && <p className="adm-note">Загрузите таблицу с названиями игр. Остальные поля можно заполнить в таблице или отредактировать позже.</p>}
      <Field label="Таблица CSV или XLSX"><input type="file" accept=".csv,.xlsx" onChange={e => {
        const input = e.target;
        const file = input.files?.[0];
        input.value = '';
        if (!file) return;
        setSheet(undefined);
        void handle(async () => {
          const parsed = await readSheet(file);
          map(Object.fromEntries(importColumns.flatMap(column => {
            const index = parsed.headers.findIndex(h => h.toLowerCase() === column.toLowerCase() ||
              (column === 'cyberTagId' && h.toLowerCase() === 'tag_id'));
            return index >= 0 ? [[column, index]] : [];
          })));
          setSheet(parsed);
        });
      }} /></Field>
      {sheet && <>
        <div className="adm-mapping">{importColumns.map(column => <Choice key={column} label={column}
          value={mapping[column]?.toString() ?? ''} empty="Не импортировать"
          options={sheet.headers.map((header, i) => ({ id: String(i), label: (i + 1) + '. ' + header }))}
          change={v => map({ ...mapping, [column]: v === '' ? undefined : +v })} />)}</div>
        {!addOnly && <Toggle label="Очищать сопоставленные поля пустыми ячейками" checked={clear} change={blind} />}
        <p>Новых {results.filter(r => r.action === 'new' && !r.errors.length).length} · обновлений {results.filter(r => r.action === 'update' && !r.errors.length).length}
          {' · с ошибками '}{results.length - valid.length}</p>
        <div className="adm-table"><table><thead><tr><th>Строка</th><th>Игра</th><th>ID тега Кибера</th><th>Операция</th><th>Проверка</th></tr></thead>
          <tbody>{results.map(row => <tr key={row.line}><td>{row.line}</td><td>{row.game?.name ?? row.name}</td><td>{row.game?.cyberTagId || '—'}</td>
            <td>{row.action === 'new' ? 'Добавление' : 'Обновление'}</td><td>{row.errors.join(' ') || ('warning' in row && row.warning) || 'Готово'}</td></tr>)}</tbody></table></div>
        <button className="adm-primary" disabled={!valid.length} onClick={() => {
          if (!confirm('Внести в черновик строки без ошибок (' + valid.length + ')?')) return;
          stage(valid); report('Импортировано ' + valid.length + ' игр в черновик, пропущено ' + (results.length - valid.length) + '.');
          setSheet(undefined);
        }}>{addOnly ? 'Добавить игры' : 'Подтвердить импорт'} ({valid.length})</button>
      </>}
    </>}
    <h3>Экспорт</h3>
    <p>В таблицах XLSX длинные встроенные изображения пропускаются.</p>
    <div className="adm-actions">
      <button onClick={() => void handle(() => exportSheet(games, 'csv'))}>Все игры CSV</button>
      <button onClick={() => void handle(() => exportSheet(games, 'xlsx'))}>Все игры XLSX</button>
    </div>
    {error && <p className="adm-error" role="alert">{error}</p>}
    {message && <p role="status">{message} Нажмите «Сохранить» для применения.</p>}
  </div>;
}
