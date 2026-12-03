import { React, ReactDOM, type AllWidgetProps, DataSourceComponent, type DataSource, jimuHistory } from 'jimu-core'
import { T, S, FONTE, rest, dataBR, vazio } from 'widgets/shared-code/pc392'

// Cabeçalho: (1) busca por código EF.VAZ, nº da OS ou rua em toda a camada OCORRÊNCIAS (ignora o filtro), leva à
// página certa e seleciona o vazamento; (2) avisos depois de cada ação feita em qualquer página (OS registrada,
// validação, reparo), comparando o vazamento selecionado antes e depois da gravação.
// useDataSources: [0] OCORRÊNCIAS (camada), [1..] data views das listas (para acompanhar a seleção).
// config.paginas: { abrirOS, validar, inicio } (ids das páginas)

const CSS = `
.bpc{height:100%;width:100%;display:flex;align-items:center;font-family:${FONTE}}
.bpc *{box-sizing:border-box}
.bpc-caixa{position:relative;width:100%;max-width:420px;margin-left:auto}
.bpc-caixa svg{position:absolute;left:11px;top:50%;transform:translateY(-50%);width:15px;height:15px;stroke:${T.muted};pointer-events:none}
.bpc-caixa input{width:100%;height:32px;border:1px solid ${T.border};border-radius:999px;padding:0 30px 0 34px;font:inherit;font-size:13px;color:${T.text};background:#f7f9fb;transition:background .12s,border-color .12s}
.bpc-caixa input:focus{outline:none;background:#fff;border-color:${T.accent};box-shadow:0 0 0 3px ${T.accentSoft}}
.bpc-caixa .x{position:absolute;right:6px;top:50%;transform:translateY(-50%);border:0;background:none;color:${T.muted};cursor:pointer;font-size:14px;width:22px;height:22px;border-radius:50%}
.bpc-caixa .x:hover{background:#eef2f5}
.bpc-pop{position:fixed;z-index:20000;background:#fff;border:1px solid ${T.border};border-radius:10px;box-shadow:0 12px 32px rgba(16,24,40,.18);padding:6px;font-family:${FONTE};max-height:min(440px,70vh);overflow:auto}
.bpc-pop *{box-sizing:border-box}
.bpc-it{display:block;width:100%;border:0;background:none;text-align:left;padding:8px 10px;border-radius:7px;cursor:pointer;font:inherit;color:${T.text}}
.bpc-it:hover,.bpc-it.sel{background:#f3f6f8}
.bpc-it .l1{display:flex;align-items:center;gap:8px;font-size:13px;font-weight:700}
.bpc-it .l2{font-size:12px;color:${T.muted};margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bpc-it .tag{font-size:10.5px;font-weight:700;border-radius:999px;padding:1px 8px}
.bpc-it .ir{margin-left:auto;font-size:11px;font-weight:600;color:${T.accent}}
.bpc-nada{padding:12px;font-size:12px;color:${T.muted}}
.bpc-dica{padding:6px 10px 4px;font-size:11px;color:${T.muted};border-top:1px solid #eef1f4;margin-top:4px}
.bpc-toast{position:fixed;right:18px;bottom:18px;z-index:20001;max-width:380px;background:${T.navy};color:#fff;border-radius:12px;box-shadow:0 16px 40px rgba(15,23,42,.35);padding:12px 14px;font-family:${FONTE};font-size:13px;line-height:1.45;display:flex;gap:10px;align-items:flex-start;animation:bpcin .18s ease-out}
.bpc-toast .ic{flex:none;width:22px;height:22px;border-radius:50%;background:rgba(255,255,255,.16);display:flex;align-items:center;justify-content:center;font-size:12px}
.bpc-toast button{margin-top:6px;border:1px solid rgba(255,255,255,.35);background:rgba(255,255,255,.1);color:#fff;border-radius:6px;padding:4px 10px;font:inherit;font-size:12px;font-weight:600;cursor:pointer}
.bpc-toast .fechar{margin:0 0 0 auto;border:0;background:none;padding:0 2px;font-size:15px;opacity:.7}
@keyframes bpcin{from{transform:translateY(8px);opacity:0}to{transform:none;opacity:1}}
`

interface Achado { oid: number, end: string, os: string, status: string, conf: string, rep: string, data: any }

const Widget = (props: AllWidgetProps<any>) => {
  const uds: any[] = (props.useDataSources as any) || []
  const pag = { abrirOS: 'page_18', validar: 'page_8', inicio: 'page_0', ...(props.config?.paginas || {}) }
  const dss = React.useRef<Array<DataSource | null>>([])
  const [def, setDef] = React.useState<any>(null)
  const [txt, setTxt] = React.useState('')
  const [res, setRes] = React.useState<Achado[] | null>(null)
  const [aberto, setAberto] = React.useState(false)
  const [sel, setSel] = React.useState(0)
  const [toast, setToast] = React.useState<null | { msg: any, ir?: [string, string] }>(null)
  const caixa = React.useRef<HTMLDivElement>(null)
  const input = React.useRef<HTMLInputElement>(null)

  const main: any = dss.current[0]
  const url = String(main?.url || '').replace(/\/+$/, '')
  const campos: string[] = (def?.fields || []).map((f: any) => f.name)
  const oidF = def?.objectIdField || 'objectid'
  const tem = (c: string) => campos.includes(c)
  const tipoOS = (def?.fields || []).find((f: any) => f.name === 'num_os')?.type || ''
  const dom = (c: string, v: any) => { const f = (def?.fields || []).find((x: any) => x.name === c); const cv = f?.domain?.codedValues?.find((x: any) => String(x.code) === String(v)); return cv ? String(cv.name) : (v ?? '') }
  const sim = (c: string, v: any) => !vazio(v) && String(dom(c, v)).toLowerCase() === 'sim'

  // situação + página de destino de um vazamento
  const onde = (a: Achado): { rot: string, cor: string, page: string, nomePag: string } => {
    if (String(a.status).toLowerCase() === 'devolvida') return { rot: 'Devolvido', cor: S.devolvido, page: pag.abrirOS, nomePag: 'Abrir OS' }
    if (sim('vaz_repaarado', a.rep)) return { rot: 'Reparado', cor: S.reparado, page: pag.inicio, nomePag: 'Início' }
    if (sim('vaz_confirmado', a.conf)) return { rot: 'Confirmado', cor: S.confirmado, page: pag.inicio, nomePag: 'Início' }
    if (!vazio(a.conf)) return { rot: 'Não confirmado', cor: T.muted, page: pag.inicio, nomePag: 'Início' }
    if (!vazio(a.os)) return { rot: 'OS aberta', cor: S.osAberta, page: pag.validar, nomePag: 'Validar' }
    return { rot: 'Sem OS', cor: S.semOS, page: pag.abrirOS, nomePag: 'Abrir OS' }
  }
  const linha = (a: any): Achado => ({ oid: a[oidF], end: a.endereco_vaz || '', os: a.num_os ?? '', status: a.status_os || '', conf: a.vaz_confirmado, rep: a.vaz_repaarado, data: a.data_rel_v })
  const out = () => [oidF, 'endereco_vaz', 'num_os', 'status_os', 'vaz_confirmado', 'vaz_repaarado', 'data_rel_v'].filter(tem).join(',')

  // ---------- busca ----------
  const timer = React.useRef<any>(null)
  const seq = React.useRef(0)
  React.useEffect(() => {
    clearTimeout(timer.current)
    const q = txt.trim()
    if (q.length < 2 || !url || !def) { setRes(null); return }
    timer.current = setTimeout(async () => {
      const n = ++seq.current
      const num = (q.match(/\d+/) || [''])[0]
      const ehCodigo = /^(ef\.?\s*vaz\.?\s*)?\d+$/i.test(q.replace(/\s+/g, ''))
      const up = q.toUpperCase().replace(/'/g, "''")
      const ors: string[] = []
      if (ehCodigo && num) {
        ors.push(`${oidF} = ${Number(num)}`)
        if (tem('num_os')) ors.push(tipoOS === 'esriFieldTypeString' ? `num_os LIKE '%${num}%'` : `num_os = ${Number(num)}`)
      }
      if (!ehCodigo || !num) {
        if (tem('endereco_vaz')) ors.push(`UPPER(endereco_vaz) LIKE '%${up}%'`)
        if (tem('num_os') && tipoOS === 'esriFieldTypeString') ors.push(`UPPER(num_os) LIKE '%${up}%'`)
      }
      if (!ors.length) { setRes([]); return }
      try {
        const r = await rest(`${url}/query`, { where: ors.join(' OR '), outFields: out(), returnGeometry: 'false', resultRecordCount: 8, orderByFields: tem('data_rel_v') ? 'data_rel_v DESC' : oidF })
        if (n !== seq.current) return
        setRes((r.features || []).map((f: any) => linha(f.attributes))); setSel(0)
      } catch (e) { if (n === seq.current) setRes([]) }
    }, 300)
    return () => clearTimeout(timer.current)
  }, [txt, url, def])

  const escolher = (a: Achado) => {
    const o = onde(a)
    setAberto(false); setTxt(''); input.current?.blur()
    jimuHistory.changePage(o.page)
    const selecionar = () => { try { (dss.current[0] as any)?.selectRecordsByIds?.([a.oid]) } catch (e) { /* ok */ } }
    selecionar(); setTimeout(selecionar, 600)
    setToast({ msg: <>Abrindo <b>EF.VAZ.{a.oid}</b> em <b>{o.nomePag}</b>. Se ele não aparecer na lista, limpe o filtro do cabeçalho.</> })
  }

  // ---------- avisos depois das ações ----------
  const foto = React.useRef<Achado | null>(null)
  const lerFoto = async (oid: number) => {
    if (!url || !def) return null
    const r = await rest(`${url}/query`, { where: `${oidF} = ${Number(oid)}`, outFields: out(), returnGeometry: 'false' })
    const f = r.features?.[0]; return f ? linha(f.attributes) : null
  }
  const aoSelecionar = React.useCallback(async () => {
    let id: any = null
    for (const d of dss.current) { const ids = (d as any)?.getSelectedRecordIds?.() || []; if (ids.length) { id = ids[0]; break } }
    if (id === null) { foto.current = null; return }
    if (foto.current?.oid === Number(id)) return
    try { foto.current = await lerFoto(Number(id)) } catch (e) { foto.current = null }
  }, [url, def])
  const tComp = React.useRef<any>(null)
  const aoMudarDados = React.useCallback(() => {
    clearTimeout(tComp.current)
    tComp.current = setTimeout(async () => {
      const antes = foto.current; if (!antes) return
      let agora: Achado | null = null
      try { agora = await lerFoto(antes.oid) } catch (e) { return }
      if (!agora) return
      foto.current = agora
      const cod = <b>EF.VAZ.{agora.oid}</b>
      if (vazio(antes.os) && !vazio(agora.os)) setToast({ msg: <>{cod}: OS <b>{agora.os}</b> registrada. Ele saiu de "Aguardando OS" e agora está em <b>Validar</b>.</>, ir: [pag.validar, 'Ir para Validar'] })
      else if (vazio(antes.conf) && !vazio(agora.conf)) setToast({ msg: <>{cod}: validação registrada — confirmado pelo cliente: <b>{dom('vaz_confirmado', agora.conf)}</b>.</> })
      else if (!sim('vaz_repaarado', antes.rep) && sim('vaz_repaarado', agora.rep)) setToast({ msg: <>{cod}: reparo registrado. ✓</> })
      else if (String(antes.os) !== String(agora.os) && !vazio(agora.os)) setToast({ msg: <>{cod}: nº da OS alterado para <b>{agora.os}</b>.</> })
    }, 900)
  }, [url, def])
  React.useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), toast.ir ? 9000 : 6000); return () => clearTimeout(t) }, [toast])
  React.useEffect(() => () => { clearTimeout(tComp.current); clearTimeout(timer.current) }, [])

  const r = caixa.current?.getBoundingClientRect()
  const teclas = (e: React.KeyboardEvent) => {
    if (!res?.length) return
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel(s => Math.min(res.length - 1, s + 1)) }
    if (e.key === 'ArrowUp') { e.preventDefault(); setSel(s => Math.max(0, s - 1)) }
    if (e.key === 'Enter') { e.preventDefault(); escolher(res[sel]) }
    if (e.key === 'Escape') setAberto(false)
  }

  if (!uds.length) return <div className='bpc'><style>{CSS}</style>Configure a camada OCORRÊNCIAS.</div>
  return (
    <div className='jimu-widget bpc'>
      <style>{CSS}</style>
      {uds.map((u, i) => (
        <DataSourceComponent key={u.dataSourceId} useDataSource={u} widgetId={props.id}
          onDataSourceCreated={(d: any) => { dss.current[i] = d; if (i === 0) setDef(d.getLayerDefinition?.() || null) }}
          onSelectionChange={aoSelecionar}
          onDataSourceInfoChange={i === 0 ? aoMudarDados : undefined} />
      ))}
      <div className='bpc-caixa' ref={caixa}>
        <svg viewBox='0 0 16 16' fill='none' strokeWidth='1.5' strokeLinecap='round'><circle cx='7' cy='7' r='4.5' /><path d='m10.5 10.5 3 3' /></svg>
        <input ref={input} value={txt} placeholder='Buscar EF.VAZ, nº da OS ou rua…' aria-label='Buscar vazamento'
          onChange={e => { setTxt(e.target.value); setAberto(true) }} onFocus={() => setAberto(true)} onKeyDown={teclas}
          onBlur={() => setTimeout(() => setAberto(false), 180)} />
        {txt && <button type='button' className='x' onClick={() => { setTxt(''); input.current?.focus() }} aria-label='Limpar busca'>×</button>}
      </div>
      {aberto && txt.trim().length >= 2 && r && ReactDOM.createPortal(
        <div className='bpc-pop' style={{ top: r.bottom + 6, left: Math.max(8, r.right - Math.max(r.width, 360)), width: Math.max(r.width, 360) }}>
          <style>{CSS}</style>
          {res === null
            ? <div className='bpc-nada'>Buscando…</div>
            : !res.length
                ? <div className='bpc-nada'>Nenhum vazamento encontrado para "{txt.trim()}".</div>
                : res.map((a, i) => {
                  const o = onde(a)
                  return (
                    <button key={a.oid} type='button' className={`bpc-it ${i === sel ? 'sel' : ''}`} onMouseDown={e => e.preventDefault()} onClick={() => escolher(a)} onMouseEnter={() => setSel(i)}>
                      <div className='l1'>EF.VAZ.{a.oid}<span className='tag' style={{ color: o.cor, background: '#f3f6f8' }}>{o.rot}</span><span className='ir'>abrir em {o.nomePag} →</span></div>
                      <div className='l2'>{[a.end || 'Endereço não informado', !vazio(a.os) ? `OS ${a.os}` : '', dataBR(a.data)].filter(Boolean).join(' · ')}</div>
                    </button>
                  )
                })}
          <div className='bpc-dica'>Busca em todos os vazamentos, sem o filtro do cabeçalho · ↑↓ e Enter para escolher</div>
        </div>, document.body)}
      {toast && ReactDOM.createPortal(
        <div className='bpc-toast' role='status'><style>{CSS}</style>
          <span className='ic'>✓</span>
          <div>{toast.msg}{toast.ir && <div><button type='button' onClick={() => { jimuHistory.changePage(toast.ir[0]); setToast(null) }}>{toast.ir[1]} →</button></div>}</div>
          <button type='button' className='fechar' onClick={() => setToast(null)} aria-label='Fechar'>×</button>
        </div>, document.body)}
    </div>
  )
}

export default Widget
