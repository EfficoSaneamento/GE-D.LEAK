import { React, ReactDOM, type AllWidgetProps, DataSourceComponent, type DataSource } from 'jimu-core'
import { T, FONTE, fmt, rest, MESES } from 'widgets/shared-code/pc392'

// Filtro geral do cabeçalho (substitui o widget Filtro nativo): Período, Tipo de vazamento e Regional.
// Aplica um WHERE em cada data source de useDataSources (camadas e data views) via updateQueryParams.
// Em cada fonte: campo de data = 1º campo "data_*" de fields; tipo_vaz / regional só se existirem na camada.
// A escolha vale durante a sessão (sessionStorage): ao abrir o app de novo, volta para "Todo o período".

type Periodo = { tipo: 'tudo' | 'mes' | 'mesAnterior' | '3m' | '12m' | 'ano' | 'pers', de?: string, ate?: string }
// tipos = Local_vaz (Rede/Ramal/Registro…) · uvv = tipo_vaz (UVV/VV) · regionais = setores (subsetor de abastecimento)
interface Estado { periodo: Periodo, tipos: string[], uvv: string[], regionais: string[] }
const VAZIO: Estado = { periodo: { tipo: 'tudo' }, tipos: [], uvv: [], regionais: [] }
const CHAVE = 'pc392_filtro_cabecalho'
const OC_ID = 'dataSource_2-19905731c2e-layer-12-19905731fb9-layer-13'

const ler = (): Estado => { try { const j = JSON.parse(sessionStorage.getItem(CHAVE) || ''); return { ...VAZIO, ...j } } catch (e) { return VAZIO } }
const gravar = (e: Estado) => { try { sessionStorage.setItem(CHAVE, JSON.stringify(e)); localStorage.removeItem(CHAVE) } catch (x) { /* ok */ } }

// ---- datas (horário de Brasília = UTC-3, sem horário de verão) ----
const hojeBR = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date()) // AAAA-MM-DD
const mesIni = (a: number, m: number) => { const d = new Date(Date.UTC(a, m, 1)); return d.toISOString().slice(0, 10) }
const maisDias = (iso: string, n: number) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const br = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`

/** [início inclusivo, fim exclusivo] em AAAA-MM-DD, ou null = sem limite */
function intervalo (p: Periodo): [string, string] | null {
  const h = hojeBR(); const a = +h.slice(0, 4); const m = +h.slice(5, 7) - 1
  switch (p.tipo) {
    case 'mes': return [mesIni(a, m), mesIni(a, m + 1)]
    case 'mesAnterior': return [mesIni(a, m - 1), mesIni(a, m)]
    case '3m': return [mesIni(a, m - 2), mesIni(a, m + 1)]
    case '12m': return [mesIni(a, m - 11), mesIni(a, m + 1)]
    case 'ano': return [mesIni(a, 0), mesIni(a + 1, 0)]
    case 'pers': return (p.de || p.ate) ? [p.de || '1900-01-01', maisDias(p.ate || h, 1)] : null
    default: return null
  }
}
function rotuloPeriodo (p: Periodo): string {
  const h = hojeBR(); const a = +h.slice(0, 4); const m = +h.slice(5, 7) - 1
  const nm = (mm: number, aa: number) => { const d = new Date(Date.UTC(aa, mm, 1)); return `${MESES[d.getUTCMonth()]}/${d.getUTCFullYear()}` }
  switch (p.tipo) {
    case 'mes': return `Mês atual (${nm(m, a)})`
    case 'mesAnterior': return `Mês anterior (${nm(m - 1, a)})`
    case '3m': return 'Últimos 3 meses'
    case '12m': return 'Últimos 12 meses'
    case 'ano': return `Ano de ${a}`
    case 'pers': return p.de && p.ate ? `${br(p.de)} a ${br(p.ate)}` : p.de ? `Desde ${br(p.de)}` : p.ate ? `Até ${br(p.ate)}` : 'Todo o período'
    default: return 'Todo o período'
  }
}

const q = (v: string) => `'${String(v).replace(/'/g, "''")}'`
const lista = (campo: string, vals: string[]) => vals.length === 1 ? `${campo} = ${q(vals[0])}` : `${campo} IN (${vals.map(q).join(',')})`

function whereDe (e: Estado, campos: { data?: string, tipo: boolean, uvv: boolean, setor?: string, local?: boolean }): string {
  const partes: string[] = []
  const iv = intervalo(e.periodo)
  if (iv && campos.data) {
    partes.push(campos.local
      ? `${campos.data} BETWEEN timestamp '${iv[0]} 00:00:00' AND timestamp '${maisDias(iv[1], -1)} 23:59:59'`
      : `${campos.data} BETWEEN timestamp '${iv[0]} 03:00:00' AND timestamp '${iv[1]} 02:59:59'`)
  }
  if (e.tipos.length && campos.tipo) partes.push(lista('Local_vaz', e.tipos))
  if (e.uvv?.length && campos.uvv) partes.push(lista('tipo_vaz', e.uvv))
  if (e.regionais.length && campos.setor) partes.push(lista(campos.setor, e.regionais))
  return partes.length ? partes.join(' AND ') : '1=1'
}

const CSS = `
.fpc{height:100%;width:100%;display:flex;align-items:center;gap:8px;font-family:${FONTE};font-size:13px;color:${T.text};white-space:nowrap;overflow:hidden}
.fpc *{box-sizing:border-box}
.fpc-ch{display:inline-flex;align-items:center;gap:7px;height:30px;padding:0 12px;border:1px solid ${T.border};border-radius:999px;background:#fff;color:${T.text};font:inherit;font-size:13px;cursor:pointer;max-width:340px;transition:border-color .12s,background .12s}
.fpc-ch:hover{border-color:${T.navy}}
.fpc-ch svg{flex:none;width:15px;height:15px;stroke:${T.muted}}
.fpc-ch .k{color:${T.muted}}
.fpc-ch .v{font-weight:600;overflow:hidden;text-overflow:ellipsis}
.fpc-ch .seta{width:10px;height:10px;stroke:${T.muted}}
.fpc-ch.on{background:${T.accentSoft};border-color:${T.accent}}
.fpc-ch.on svg{stroke:${T.accent}}
.fpc-ch.on .v{color:${T.accent}}
.fpc-ch:disabled{opacity:.5;cursor:not-allowed}
.fpc-sep{width:1px;height:20px;background:${T.border};margin:0 2px}
.fpc-n{color:${T.muted};font-size:12px}
.fpc-n b{color:${T.text};font-size:14px;font-variant-numeric:tabular-nums}
.fpc-limpar{border:0;background:none;color:${T.accent};font:inherit;font-size:12px;font-weight:600;cursor:pointer;padding:4px 6px;border-radius:6px}
.fpc-limpar:hover{background:${T.accentSoft}}
.fpc-pop{position:fixed;z-index:20000;background:#fff;border:1px solid ${T.border};border-radius:10px;box-shadow:0 12px 32px rgba(16,24,40,.18);padding:8px;font-family:${FONTE};font-size:13px;color:${T.text};min-width:240px;max-height:min(420px,70vh);overflow:auto}
.fpc-pop *{box-sizing:border-box}
.fpc-op{display:flex;align-items:center;gap:8px;width:100%;padding:7px 10px;border:0;background:none;border-radius:6px;font:inherit;color:inherit;text-align:left;cursor:pointer}
.fpc-op:hover{background:#f3f6f8}
.fpc-op.sel{background:${T.accentSoft};color:${T.accent};font-weight:600}
.fpc-op input{accent-color:${T.accent};margin:0}
.fpc-op .c{margin-left:auto;color:${T.muted};font-size:11px}
.fpc-tit{font-size:11px;font-weight:700;letter-spacing:.05em;color:${T.muted};text-transform:uppercase;padding:6px 10px 4px}
.fpc-hr{height:1px;background:${T.border};margin:6px 0}
.fpc-pers{display:grid;grid-template-columns:1fr 1fr;gap:6px;padding:4px 10px 6px}
.fpc-pers label{font-size:11px;color:${T.muted};display:flex;flex-direction:column;gap:3px}
.fpc-pers input{height:30px;border:1px solid ${T.border};border-radius:6px;padding:0 6px;font:inherit;font-size:12px}
.fpc-rod{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 6px 2px}
.fpc-ok{background:${T.navy};color:#fff;border:0;border-radius:6px;padding:6px 14px;font:inherit;font-size:12px;font-weight:600;cursor:pointer}
.fpc-badge{display:inline-flex;align-items:center;justify-content:center;min-width:18px;height:18px;border-radius:9px;background:${T.accent};color:#fff;font-size:11px;font-weight:700;padding:0 5px}
.fpc-pills{display:flex;flex-wrap:wrap;gap:6px;padding:2px 6px 6px}
.fpc-pills button{border:1px solid ${T.border};background:#fff;border-radius:999px;padding:5px 10px;font:inherit;font-size:12px;cursor:pointer;color:${T.text}}
.fpc-pills button.sel{background:${T.accentSoft};border-color:${T.accent};color:${T.accent};font-weight:600}
.fpc-pop.compacto{left:8px!important;right:8px;min-width:0}
.fpc-busca{width:100%;height:30px;border:1px solid ${T.border};border-radius:6px;padding:0 8px;font:inherit;font-size:12px;margin-bottom:4px}
`

const Ic = {
  cal: <svg viewBox='0 0 16 16' fill='none' strokeWidth='1.4' strokeLinecap='round'><rect x='2' y='3' width='12' height='11' rx='2' /><path d='M2 6.5h12M5.5 1.8v2.4M10.5 1.8v2.4' /></svg>,
  gota: <svg viewBox='0 0 16 16' fill='none' strokeWidth='1.4' strokeLinejoin='round'><path d='M8 1.8S3.5 7 3.5 10a4.5 4.5 0 0 0 9 0C12.5 7 8 1.8 8 1.8z' /></svg>,
  pin: <svg viewBox='0 0 16 16' fill='none' strokeWidth='1.4' strokeLinejoin='round'><path d='M8 14.5s4.5-4.2 4.5-8a4.5 4.5 0 0 0-9 0c0 3.8 4.5 8 4.5 8z' /><circle cx='8' cy='6.5' r='1.6' /></svg>,
  seta: <svg className='seta' viewBox='0 0 10 10' fill='none' strokeWidth='1.5' strokeLinecap='round'><path d='M2 3.5 5 6.5 8 3.5' /></svg>
}

function Pop ({ ancora, fechar, children, compacto }: { ancora: HTMLElement, fechar: () => void, children: any, compacto?: boolean }) {
  const ref = React.useRef<HTMLDivElement>(null)
  const r = ancora.getBoundingClientRect()
  React.useEffect(() => {
    const fora = (ev: MouseEvent) => { if (!ref.current?.contains(ev.target as Node) && !ancora.contains(ev.target as Node)) fechar() }
    const esc = (ev: KeyboardEvent) => { if (ev.key === 'Escape') fechar() }
    document.addEventListener('mousedown', fora); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', fora); document.removeEventListener('keydown', esc) }
  }, [ancora, fechar])
  const left = Math.max(8, Math.min(r.left, window.innerWidth - 300))
  return ReactDOM.createPortal(<div ref={ref} className={`fpc-pop ${compacto ? 'compacto' : ''}`} style={{ top: r.bottom + 6, left }}><style>{CSS}</style>{children}</div>, document.body)
}

interface Opcao { valor: string, nome: string }

function Multi ({ opcoes, sel, onChange, vazioTxt }: { opcoes: Opcao[], sel: string[], onChange: (v: string[]) => void, vazioTxt: string }) {
  const [busca, setBusca] = React.useState('')
  const vis = opcoes.filter(o => o.nome.toLowerCase().includes(busca.toLowerCase()))
  const alterna = (v: string) => onChange(sel.includes(v) ? sel.filter(x => x !== v) : [...sel, v])
  return (
    <>
      {opcoes.length > 8 && <input className='fpc-busca' placeholder='Buscar…' value={busca} onChange={e => setBusca(e.target.value)} autoFocus />}
      <button type='button' className={`fpc-op ${sel.length ? '' : 'sel'}`} onClick={() => onChange([])}>{vazioTxt}</button>
      <div className='fpc-hr' />
      {vis.length ? vis.map(o => (
        <label key={o.valor} className={`fpc-op ${sel.includes(o.valor) ? 'sel' : ''}`}>
          <input type='checkbox' checked={sel.includes(o.valor)} onChange={() => alterna(o.valor)} />{o.nome}
        </label>
      )) : <div className='fpc-op' style={{ color: T.muted, cursor: 'default' }}>Nenhuma opção</div>}
    </>
  )
}

const PRESETS: Array<Periodo['tipo']> = ['mes', 'mesAnterior', '3m', '12m', 'ano', 'tudo']

const Widget = (props: AllWidgetProps<any>) => {
  const uds: any[] = (props.useDataSources as any) || []
  const dss = React.useRef<Array<DataSource | null>>([])
  const [est, setEst] = React.useState<Estado>(ler)
  const [aberto, setAberto] = React.useState<null | 'p' | 't' | 'u' | 'r' | 'f'>(null)
  // largura do widget: abaixo de 640px (celular/tablet) vira um botão único "Filtros"
  const raiz = React.useRef<HTMLDivElement>(null)
  const [compacto, setCompacto] = React.useState(false)
  React.useEffect(() => {
    if (!raiz.current) return
    const ro = new (window as any).ResizeObserver((e: any) => { const w = e[0].contentRect.width; if (w > 0) setCompacto(w < 640) })
    ro.observe(raiz.current)
    return () => ro.disconnect()
  }, [])
  const [ancora, setAncora] = React.useState<HTMLElement | null>(null)
  const [ops, setOps] = React.useState<{ tipo: Opcao[] | null, uvv: Opcao[] | null, regional: Opcao[] | null }>({ tipo: null, uvv: null, regional: null })
  const [total, setTotal] = React.useState<number | null>(null)
  const [pers, setPers] = React.useState({ de: est.periodo.de || '', ate: est.periodo.ate || '' })
  const estRef = React.useRef(est); estRef.current = est

  const camposDe = (i: number) => {
    const ds: any = dss.current[i]; const u = uds[i]
    const sch = Object.keys(ds?.getSchema?.()?.fields || {})
    const tz = ds?.getLayerDefinition?.()?.dateFieldsTimeReference?.timeZone
    return {
      local: !!tz && !/^(UTC|Coordinated Universal Time)$/i.test(String(tz)),
      data: (u?.fields || []).find((f: string) => /^data_/.test(f)),
      tipo: sch.includes('Local_vaz'), // Rede / Ramal / Registro…
      uvv: sch.includes('tipo_vaz'), // UVV / VV
      setor: sch.find((f: string) => /^subsetor_abastecimento/.test(f)) // subsetor_abastecimento(_v|_r)
    }
  }
  const aplicarEm = (i: number, e: Estado) => {
    const ds: any = dss.current[i]; if (!ds?.updateQueryParams) return
    try { ds.updateQueryParams({ where: whereDe(e, camposDe(i)) }, props.id) } catch (x) { /* ok */ }
  }

  // contagem de vazamentos no filtro (camada OCORRÊNCIAS)
  const timer = React.useRef<any>(null)
  const contar = React.useCallback(() => {
    clearTimeout(timer.current)
    timer.current = setTimeout(async () => {
      const i = uds.findIndex(u => u.dataSourceId === OC_ID)
      const ds: any = dss.current[i]; if (!ds?.url) return
      try {
        const r = await rest(`${String(ds.url).replace(/\/+$/, '')}/query`, { where: whereDe(estRef.current, camposDe(i)), returnCountOnly: 'true' })
        setTotal(r.count ?? null)
      } catch (x) { setTotal(null) }
    }, 250)
  }, [uds])

  // opções: domínio da camada ou valores distintos. Setor junta as 3 camadas (OCORRÊNCIAS, RELATÓRIOS, EXTENSÃO),
  // para aparecerem também setores trabalhados sem vazamento no período (ex.: Santana).
  const carregarOpcoes = async (ds: any) => {
    const url = String(ds.url).replace(/\/+$/, '')
    const base = url.replace(/\/\d+$/, '')
    const um = async (u: string, campo: string): Promise<Opcao[] | null> => {
      let def: any = null
      try { def = u === url ? ds.getLayerDefinition?.() : await rest(u, {}) } catch (x) { return null }
      const f = (def?.fields || []).find((x: any) => x.name === campo)
      if (!f) return null
      if (f.domain?.type === 'codedValue') return f.domain.codedValues.map((cv: any) => ({ valor: String(cv.code), nome: String(cv.name) }))
      try {
        const r = await rest(`${u}/query`, { where: `${campo} IS NOT NULL`, outFields: campo, returnDistinctValues: 'true', returnGeometry: 'false', orderByFields: campo })
        return (r.features || []).map((x: any) => String(x.attributes[campo])).filter((v: string) => v.trim()).map((v: string) => ({ valor: v, nome: v }))
      } catch (x) { return [] }
    }
    const [tipo, uvv, s2, s0, s1] = await Promise.all([
      um(url, 'Local_vaz'), um(url, 'tipo_vaz'),
      um(url, 'subsetor_abastecimento_v'), um(`${base}/0`, 'subsetor_abastecimento'), um(`${base}/1`, 'subsetor_abastecimento_r')
    ])
    const setores = new Map<string, Opcao>()
    ;[s2, s0, s1].forEach(l => (l || []).forEach(o => { if (!setores.has(o.valor)) setores.set(o.valor, o) }))
    const regional = s2 === null && s0 === null && s1 === null ? null : [...setores.values()].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
    setOps({ tipo, uvv, regional })
  }

  const mudar = (e: Estado) => {
    setEst(e); gravar(e)
    uds.forEach((_, i) => aplicarEm(i, e))
    contar()
  }
  React.useEffect(() => () => clearTimeout(timer.current), [])

  const abrir = (qual: 'p' | 't' | 'u' | 'r' | 'f') => (ev: React.MouseEvent<HTMLButtonElement>) => {
    if (aberto === qual) { setAberto(null); return }
    setAncora(ev.currentTarget); setAberto(qual)
    if (qual === 'p') setPers({ de: est.periodo.de || '', ate: est.periodo.ate || '' })
  }
  const fechar = React.useCallback(() => setAberto(null), [])

  if (!uds.length) return <div className='fpc'><style>{CSS}</style>Configure as camadas do filtro.</div>

  const nomes = (lst: Opcao[] | null, sel: string[], todos: string) => {
    if (!sel.length) return todos
    if (sel.length === 1) return lst?.find(o => o.valor === sel[0])?.nome || sel[0]
    return `${sel.length} selecionados`
  }
  const uvvSel = est.uvv || []
  const ativo = est.periodo.tipo !== 'tudo' || est.tipos.length > 0 || uvvSel.length > 0 || est.regionais.length > 0
  const semRegional = ops.regional === null
  const nAtivos = (est.periodo.tipo !== 'tudo' ? 1 : 0) + (est.tipos.length ? 1 : 0) + (uvvSel.length ? 1 : 0) + (est.regionais.length ? 1 : 0)

  return (
    <div className='jimu-widget fpc' ref={raiz}>
      <style>{CSS}</style>
      {uds.map((u, i) => (
        <DataSourceComponent key={u.dataSourceId} useDataSource={u} widgetId={props.id}
          onDataSourceCreated={(ds: any) => {
            dss.current[i] = ds; aplicarEm(i, estRef.current)
            if (u.dataSourceId === OC_ID) { carregarOpcoes(ds); contar() }
          }} />
      ))}

      {compacto && (
        <button type='button' className={`fpc-ch ${ativo ? 'on' : ''}`} onClick={abrir('f')} title='Filtros'>
          <svg viewBox='0 0 16 16' fill='none' strokeWidth='1.4' strokeLinejoin='round'><path d='M2 3h12L9.5 8.5V13l-3 1.5v-6z' /></svg>
          <span className='v'>Filtros</span>
          {ativo && <span className='fpc-badge'>{nAtivos}</span>}
          {Ic.seta}
        </button>
      )}
      {!compacto && <>
      <button type='button' className={`fpc-ch ${est.periodo.tipo !== 'tudo' ? 'on' : ''}`} onClick={abrir('p')} title='Período'>
        {Ic.cal}<span className='k'>Período</span><span className='v'>{rotuloPeriodo(est.periodo)}</span>{Ic.seta}
      </button>
      <button type='button' className={`fpc-ch ${est.tipos.length ? 'on' : ''}`} onClick={abrir('t')} title='Tipo de vazamento: onde o indício foi apontado (Rede, Ramal, Registro…)' disabled={ops.tipo === null}>
        {Ic.gota}<span className='k'>Tipo</span><span className='v'>{nomes(ops.tipo, est.tipos, 'Todos')}</span>{Ic.seta}
      </button>
      {ops.uvv !== null && (
        <button type='button' className={`fpc-ch ${uvvSel.length ? 'on' : ''}`} onClick={abrir('u')} title='UVV / VV (classificação do vazamento)'>
          <span className='k'>UVV/VV</span><span className='v'>{nomes(ops.uvv, uvvSel, 'Todos')}</span>{Ic.seta}
        </button>
      )}
      <button type='button' className={`fpc-ch ${est.regionais.length ? 'on' : ''}`} onClick={abrir('r')} disabled={semRegional}
        title={semRegional ? 'As camadas não têm o campo "Subsetor de abastecimento"' : 'Setor (subsetor de abastecimento): Santana, Freguesia do Ó, Pirituba…'}>
        {Ic.pin}<span className='k'>Setor</span><span className='v'>{semRegional ? 'indisponível' : nomes(ops.regional, est.regionais, 'Todos')}</span>{Ic.seta}
      </button>
      <span className='fpc-sep' />
      </>}
      <span className='fpc-n'>{total === null ? 'contando…' : <><b>{fmt(total)}</b> vazamentos{ativo && !compacto ? ' no filtro' : ''}</>}</span>
      {ativo && <button type='button' className='fpc-limpar' onClick={() => mudar(VAZIO)}>{compacto ? '✕ Limpar' : '✕ Limpar filtros'}</button>}

      {aberto === 'f' && ancora && (
        <Pop ancora={ancora} fechar={fechar} compacto>
          <div className='fpc-tit'>Período · {rotuloPeriodo(est.periodo)}</div>
          <div className='fpc-pills'>
            {PRESETS.map(t => (
              <button key={t} type='button' className={est.periodo.tipo === t ? 'sel' : ''} onClick={() => mudar({ ...est, periodo: { tipo: t } })}>
                {{ mes: 'Mês atual', mesAnterior: 'Mês anterior', '3m': '3 meses', '12m': '12 meses', ano: 'Este ano', tudo: 'Tudo', pers: 'Personalizado' }[t]}
              </button>
            ))}
          </div>
          <div className='fpc-hr' />
          <div className='fpc-tit'>Tipo de vazamento</div>
          <Multi opcoes={ops.tipo || []} sel={est.tipos} vazioTxt='Todos os tipos' onChange={v => mudar({ ...est, tipos: v })} />
          {ops.uvv !== null && <>
            <div className='fpc-hr' />
            <div className='fpc-tit'>UVV / VV</div>
            <Multi opcoes={ops.uvv || []} sel={uvvSel} vazioTxt='Todos' onChange={v => mudar({ ...est, uvv: v })} />
          </>}
          {!semRegional && <>
            <div className='fpc-hr' />
            <div className='fpc-tit'>Setor</div>
            <Multi opcoes={ops.regional || []} sel={est.regionais} vazioTxt='Todos os setores' onChange={v => mudar({ ...est, regionais: v })} />
          </>}
          <div className='fpc-rod'><span /><button type='button' className='fpc-ok' onClick={fechar}>Ver resultados</button></div>
        </Pop>
      )}

      {aberto === 'p' && ancora && (
        <Pop ancora={ancora} fechar={fechar}>
          <div className='fpc-tit'>Período do relato</div>
          {PRESETS.map(t => (
            <button key={t} type='button' className={`fpc-op ${est.periodo.tipo === t ? 'sel' : ''}`} onClick={() => { mudar({ ...est, periodo: { tipo: t } }); fechar() }}>
              {rotuloPeriodo({ tipo: t })}
            </button>
          ))}
          <div className='fpc-hr' />
          <div className='fpc-tit'>Personalizado</div>
          <div className='fpc-pers'>
            <label>De<input type='date' value={pers.de} max={pers.ate || undefined} onChange={e => setPers({ ...pers, de: e.target.value })} /></label>
            <label>Até<input type='date' value={pers.ate} min={pers.de || undefined} onChange={e => setPers({ ...pers, ate: e.target.value })} /></label>
          </div>
          <div className='fpc-rod'>
            <span style={{ fontSize: 11, color: T.muted }}>Datas no horário de Brasília</span>
            <button type='button' className='fpc-ok' disabled={!pers.de && !pers.ate} onClick={() => { mudar({ ...est, periodo: { tipo: 'pers', de: pers.de || undefined, ate: pers.ate || undefined } }); fechar() }}>Aplicar</button>
          </div>
        </Pop>
      )}
      {aberto === 't' && ancora && (
        <Pop ancora={ancora} fechar={fechar}>
          <div className='fpc-tit'>Tipo de vazamento</div>
          <Multi opcoes={ops.tipo || []} sel={est.tipos} vazioTxt='Todos os tipos' onChange={v => mudar({ ...est, tipos: v })} />
        </Pop>
      )}
      {aberto === 'u' && ancora && (
        <Pop ancora={ancora} fechar={fechar}>
          <div className='fpc-tit'>UVV / VV</div>
          <Multi opcoes={ops.uvv || []} sel={uvvSel} vazioTxt='Todos' onChange={v => mudar({ ...est, uvv: v })} />
        </Pop>
      )}
      {aberto === 'r' && ancora && (
        <Pop ancora={ancora} fechar={fechar}>
          <div className='fpc-tit'>Setor (subsetor de abastecimento)</div>
          <Multi opcoes={ops.regional || []} sel={est.regionais} vazioTxt='Todos os setores' onChange={v => mudar({ ...est, regionais: v })} />
        </Pop>
      )}
    </div>
  )
}

export default Widget
