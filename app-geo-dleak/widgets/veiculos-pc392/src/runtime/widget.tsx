import { React, type AllWidgetProps } from 'jimu-core'
import { loadArcGISJSAPIModules } from 'jimu-arcgis'
import { T, FONTE, fmt, rest, dataBR } from 'widgets/shared-code/pc392'
import { portal } from 'widgets/shared-code/configurar'

// Página "Veículos": onde estão os veículos das equipes agora (Contele Fleet), com um carrinho no mapa.
// Os dados vêm das camadas que o Notebook "Sincronizar Contele PC392" atualiza a cada 15 min (tag pc392-contele):
//   /0 = posição atual (um ponto por veículo) · /1 = trajeto (histórico de posições).
// A chave da Contele NUNCA passa pelo app: o app só lê as camadas do ArcGIS.
// config.camadaUrl (opcional): …/FeatureServer da camada de veículos. config.webmapItemId (opcional): mapa de fundo.

const WEBMAP = '699d64937a184cf89462f290d1a8e6c7'
const CACHE = 'pc392_veiculos_url'
const HORAS_SEM_SINAL = 3
const SYNC_ATRASADO_MIN = 45

type Sit = 'ligado' | 'desligado' | 'semSinal'
const COR: { [k in Sit]: string } = { ligado: '#16a34a', desligado: '#2563eb', semSinal: '#94a3b8' }
const ROT: { [k in Sit]: string } = { ligado: 'Ligado', desligado: 'Desligado', semSinal: 'Sem comunicação' }

interface Veic { oid: number, id: string, nome: string, placa: string, modelo: string, motorista: string, sit: Sit, velocidade: number | null, lat: number | null, lon: number | null, em: number | null, sync: number | null, geom: any }

/** Carrinho visto de lado, na cor da situação (vira imagem para o mapa e para a lista). */
export const svgCarro = (cor: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="44" height="30" viewBox="0 0 44 30"><ellipse cx="22" cy="27.3" rx="17" ry="2.4" fill="rgba(0,0,0,.22)"/><path d="M3.5 21v-5c0-1.5 1-2.7 2.4-3l4.7-1 4.6-5.5A4 4 0 0 1 18.3 5h10.4a4 4 0 0 1 3.1 1.5l4.6 5.5 3.1.8c1.4.4 2.5 1.7 2.5 3.2V21a2 2 0 0 1-2 2H5.5a2 2 0 0 1-2-2z" fill="${cor}" stroke="#fff" stroke-width="1.6"/><path d="M13.3 12l3.7-4.4c.4-.4.9-.6 1.5-.6h4.4v5zM25 7h3.8c.6 0 1.1.2 1.5.6L34 12h-9z" fill="#e0f2fe"/><circle cx="12" cy="23" r="3.7" fill="#1f2933" stroke="#fff" stroke-width="1.6"/><circle cx="33" cy="23" r="3.7" fill="#1f2933" stroke="#fff" stroke-width="1.6"/><circle cx="12" cy="23" r="1.3" fill="#cbd2d9"/><circle cx="33" cy="23" r="1.3" fill="#cbd2d9"/></svg>`
const urlCarro = (cor: string) => 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svgCarro(cor))

const semBarra = (u: string) => String(u || '').replace(/\/+$/, '').replace(/\/\d+$/, '')
const haQuanto = (ms: number | null) => {
  if (!ms) return '—'
  const min = Math.max(0, Math.round((Date.now() - ms) / 60000))
  if (min < 1) return 'agora'
  if (min < 60) return `há ${min} min`
  const h = Math.floor(min / 60); if (h < 48) return `há ${h} h${min % 60 ? ` ${min % 60} min` : ''}`
  return `há ${Math.round(h / 24)} dias`
}
const hora = (ms: number | null) => ms ? new Date(ms).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }) : '—'
const hojeISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
const somaDia = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }

/** Situação: a do Contele, mas posição velha (mais de 3 h) conta como sem comunicação. */
export function situacao (txt: any, em: number | null): Sit {
  if (!em || Date.now() - em > HORAS_SEM_SINAL * 3600000) return 'semSinal'
  const s = String(txt || '').toLowerCase()
  if (s.startsWith('ligado')) return 'ligado'
  if (s.startsWith('desligado')) return 'desligado'
  return 'semSinal'
}

/** Acha a camada de veículos: config → cache do navegador → busca pela tag → camada no mapa do app. Devolve …/FeatureServer. */
async function acharCamada (cfg: string, webmap: string): Promise<string> {
  if (cfg) return semBarra(cfg)
  const ok = async (u: string) => { try { const r = await rest(`${u}/0`, {}); return Array.isArray(r.fields) && r.fields.some((f: any) => f.name === 'veiculo_id') } catch (e) { return false } }
  try { const c = localStorage.getItem(CACHE); if (c && await ok(c)) return c } catch (e) { /* sem localStorage */ }
  const p = portal()
  const guardar = (u: string) => { try { localStorage.setItem(CACHE, u) } catch (e) { /* ok */ } return u }
  if (p) {
    try {
      const r = await rest(`${p}/search`, { q: 'tags:"pc392-contele" AND type:"Feature Service"', num: 10 })
      for (const it of (r.results || [])) { const u = semBarra(it.url); if (u && await ok(u)) return guardar(u) }
    } catch (e) { /* tenta pelo mapa */ }
    try {
      const d = await rest(`${p}/content/items/${webmap}/data`, {})
      const todas = (d.operationalLayers || []).flatMap((l: any) => [l, ...(l.layers || [])])
      const l = todas.find((x: any) => x.id === 'contele_veiculos_pc392') || todas.find((x: any) => /contele|ve[ií]culos/i.test(String(x.title || '')) && x.url)
      if (l?.url && await ok(semBarra(l.url))) return guardar(semBarra(l.url))
    } catch (e) { /* não achou */ }
  }
  return ''
}

const CSS = `
.vpc{height:100%;width:100%;overflow:hidden;background:${T.bg};font-family:${FONTE};color:${T.text};box-sizing:border-box;padding:12px;display:flex;flex-direction:column;gap:12px}
.vpc *{box-sizing:border-box}
.vpc-top{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
.vpc-top h2{margin:0;font-size:19px;color:${T.navy};display:flex;align-items:center;gap:8px}
.vpc-top h2 img{width:34px;height:23px}
.vpc-top p{margin:2px 0 0;font-size:12px;color:${T.muted}}
.vpc-kpis{display:flex;gap:8px;margin-left:auto;flex-wrap:wrap}
.vpc-k{background:#fff;border:1px solid ${T.border};border-left:4px solid var(--c);border-radius:10px;padding:6px 12px;min-width:104px;cursor:pointer;font:inherit;color:inherit;text-align:left}
.vpc-k.on{box-shadow:0 0 0 2px var(--c) inset}
.vpc-k .v{font-size:22px;font-weight:700;line-height:1.1;font-variant-numeric:tabular-nums}
.vpc-k .t{font-size:11px;color:${T.muted}}
.vpc-btn{height:34px;border-radius:8px;border:1px solid ${T.border};background:#fff;color:${T.navy};font:inherit;font-size:12.5px;font-weight:600;padding:0 12px;cursor:pointer}
.vpc-btn:hover{border-color:${T.navy}}
.vpc-aviso{background:#fff8ed;border:1px solid #fcd9a8;border-radius:10px;padding:9px 12px;font-size:12.5px;line-height:1.45}
.vpc-corpo{flex:1;min-height:0;display:grid;grid-template-columns:370px minmax(0,1fr);gap:12px}
.vpc-card{background:#fff;border:1px solid ${T.border};border-radius:12px;box-shadow:0 1px 2px rgba(16,24,40,.05);min-width:0;min-height:0}
.vpc-lista{display:flex;flex-direction:column;padding:12px;gap:8px;overflow:auto}
.vpc-it{display:flex;gap:10px;align-items:flex-start;width:100%;text-align:left;border:1px solid ${T.border};border-radius:10px;background:#fff;padding:10px;cursor:pointer;font:inherit;color:inherit}
.vpc-it:hover{background:#f7f9fb}
.vpc-it.sel{border-color:${T.navy};background:#eaf1f6;box-shadow:inset 3px 0 0 ${T.navy}}
.vpc-it img{flex:none;width:44px;height:30px;margin-top:2px}
.vpc-it .c{flex:1;min-width:0}
.vpc-it .l1{display:flex;justify-content:space-between;gap:6px;align-items:center}
.vpc-it .pl{font-size:14px;font-weight:700;letter-spacing:.02em}
.vpc-it .l2,.vpc-it .l3{font-size:12px;color:${T.muted};margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vpc-it .l2 b{color:${T.text};font-weight:600}
.vpc-tag{font-size:10.5px;font-weight:700;border-radius:999px;padding:2px 8px;white-space:nowrap}
.vpc-det{border-top:1px solid #eef1f4;margin-top:8px;padding-top:8px;display:flex;flex-direction:column;gap:8px}
.vpc-det .g{display:grid;grid-template-columns:auto 1fr;gap:3px 10px;font-size:12px}
.vpc-det .g span{color:${T.muted}}
.vpc-det .a{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.vpc-det input{height:30px;border:1px solid ${T.border};border-radius:7px;padding:0 8px;font:inherit;font-size:12.5px}
.vpc-mapa{position:relative;overflow:hidden}
.vpc-v{position:absolute;inset:0}
.vpc-leg{position:absolute;left:10px;bottom:10px;z-index:2;background:rgba(255,255,255,.95);border:1px solid ${T.border};border-radius:8px;padding:6px 10px;font-size:11.5px;display:flex;gap:12px;align-items:center;box-shadow:0 2px 8px rgba(16,24,40,.1)}
.vpc-leg span{display:flex;align-items:center;gap:4px}
.vpc-leg img{width:26px;height:18px}
.vpc-vazio{flex:1;display:flex;align-items:center;justify-content:center;text-align:center;color:${T.muted};font-size:13px;padding:20px;line-height:1.5}
@media (max-width:900px){.vpc{overflow:auto}.vpc-corpo{display:flex;flex-direction:column}.vpc-mapa{height:420px;flex:none}.vpc-lista{max-height:none;overflow:visible}.vpc-kpis{margin-left:0}}
`

const Widget = (props: AllWidgetProps<any>) => {
  const webmap = props.config?.webmapItemId || WEBMAP
  const [url, setUrl] = React.useState('')
  const [procurando, setProcurando] = React.useState(true)
  const [veics, setVeics] = React.useState<Veic[] | null>(null)
  const [erro, setErro] = React.useState('')
  const [selId, setSelId] = React.useState<string | null>(null)
  const [filtro, setFiltro] = React.useState<Sit | ''>('')
  const [diaTraj, setDiaTraj] = React.useState(hojeISO())
  const [traj, setTraj] = React.useState<{ id: string, dia: string, pts: Array<{ x: number, y: number, em: number, vel: number | null }> } | null>(null)
  const [, setTique] = React.useState(0)
  const div = React.useRef<HTMLDivElement>(null)
  const mapa = React.useRef<any>(null) // { view, glCarros, glTraj, Graphic }
  const [mapaOk, setMapaOk] = React.useState(false)
  const selRef = React.useRef<string | null>(null); selRef.current = selId

  // 1) acha a camada
  React.useEffect(() => {
    let vivo = true
    acharCamada(String(props.config?.camadaUrl || ''), webmap).then(u => { if (vivo) { setUrl(u); setProcurando(false) } }).catch(() => { if (vivo) setProcurando(false) })
    return () => { vivo = false }
  }, [props.config?.camadaUrl, webmap])

  // 2) lê as posições (e de novo a cada minuto)
  const carregar = React.useCallback(async () => {
    if (!url) return
    try {
      const r = await rest(`${url}/0/query`, { where: '1=1', outFields: '*', returnGeometry: 'true', outSR: 102100, resultRecordCount: 500 })
      const lista: Veic[] = (r.features || []).map((f: any) => {
        const a = f.attributes || {}
        const em = a.posicao_em ? Number(a.posicao_em) : null
        const vel = a.velocidade === null || a.velocidade === undefined || a.velocidade === '' ? null : Number(a.velocidade)
        return {
          oid: a.OBJECTID ?? a.objectid, id: String(a.veiculo_id ?? a.OBJECTID), nome: String(a.veiculo || ''), placa: String(a.placa || a.veiculo || '—'),
          modelo: String(a.modelo || ''), motorista: String(a.motorista || '').trim(), sit: situacao(a.situacao, em), velocidade: isNaN(vel) ? null : vel,
          lat: a.latitude ?? null, lon: a.longitude ?? null, em, sync: a.sincronizado_em ? Number(a.sincronizado_em) : null, geom: f.geometry && f.geometry.x !== undefined ? f.geometry : null
        }
      })
      const ordem: Sit[] = ['ligado', 'desligado', 'semSinal']
      lista.sort((a, b) => ordem.indexOf(a.sit) - ordem.indexOf(b.sit) || a.placa.localeCompare(b.placa))
      setVeics(lista); setErro('')
    } catch (e) { setErro(String((e as any)?.message || e)) }
  }, [url])
  React.useEffect(() => {
    carregar()
    const t = setInterval(() => { carregar(); setTique(x => x + 1) }, 60000)
    return () => clearInterval(t)
  }, [carregar])

  // 3) mapa: fundo do mapa do app (camadas desligadas; dá para ligar na lista) + carrinhos
  React.useEffect(() => {
    let vivo = true; let view: any = null
    loadArcGISJSAPIModules(['esri/WebMap', 'esri/views/MapView', 'esri/layers/GraphicsLayer', 'esri/Graphic', 'esri/widgets/LayerList', 'esri/widgets/Expand'])
      .then(([WebMap, MapView, GraphicsLayer, Graphic, LayerList, Expand]) => {
        if (!vivo || !div.current) return
        const map = new WebMap({ portalItem: { id: webmap } })
        view = new MapView({ container: div.current, map, ui: { components: ['zoom'] }, constraints: { snapToZoom: false }, popupEnabled: false })
        const glTraj = new GraphicsLayer({ title: 'Trajeto do veículo', listMode: 'hide' })
        const glCarros = new GraphicsLayer({ title: 'Veículos', listMode: 'hide' })
        map.when(() => {
          // só os carrinhos aparecem ao abrir: o resto do mapa fica desligado (mais leve), mas continua na lista de camadas
          map.layers.forEach((l: any) => { l.visible = false })
          map.addMany([glTraj, glCarros])
        })
        try { view.ui.add(new Expand({ view, content: new LayerList({ view }), expandTooltip: 'Camadas do mapa (setores, plantas, redes…)' }), 'top-left') } catch (e) { /* ok */ }
        view.on('click', (ev: any) => {
          view.hitTest(ev, { include: [glCarros] }).then((h: any) => {
            const g = (h.results || []).find((x: any) => x.graphic?.attributes?.id)?.graphic
            if (g) setSelId(String(g.attributes.id))
          }).catch(() => {})
        })
        mapa.current = { view, glCarros, glTraj, Graphic, enquadrou: false }
        view.when(() => { if (vivo) setMapaOk(true) })
      })
      .catch((e: any) => { if (vivo) setErro(`Não foi possível abrir o mapa: ${e?.message || e}`) })
    return () => { vivo = false; mapa.current = null; try { view?.destroy() } catch (e) { /* ok */ } }
  }, [webmap])

  // 4) desenha os carrinhos
  React.useEffect(() => {
    const m = mapa.current; if (!m || !mapaOk || !veics) return
    m.glCarros.removeAll()
    const vis = veics.filter(v => v.geom && (!filtro || v.sit === filtro))
    vis.forEach(v => {
      const sel = v.id === selId
      const geometry = { type: 'point', x: v.geom.x, y: v.geom.y, spatialReference: { wkid: 102100 } }
      m.glCarros.add(new m.Graphic({ geometry, attributes: { id: v.id }, symbol: { type: 'picture-marker', url: urlCarro(COR[v.sit]), width: sel ? '54px' : '40px', height: sel ? '37px' : '27px' } }))
      m.glCarros.add(new m.Graphic({
        geometry, attributes: { id: v.id },
        symbol: { type: 'text', text: v.placa, color: sel ? '#ffffff' : [31, 41, 51, 1], backgroundColor: sel ? [31, 59, 77, 1] : undefined, haloColor: sel ? undefined : [255, 255, 255, 1], haloSize: sel ? 0 : 1.6, yoffset: sel ? -27 : -22, font: { size: sel ? 11 : 10, weight: 'bold', family: 'Segoe UI' } }
      }))
    })
    if (!m.enquadrou && vis.length) {
      m.enquadrou = true
      m.view.goTo(vis.length === 1 ? { target: m.glCarros.graphics.getItemAt(0), zoom: 15 } : m.glCarros.graphics.toArray(), { animate: false }).then(() => { if (vis.length > 1) m.view.zoom = Math.min(m.view.zoom - 0.3, 16) }).catch(() => {})
    }
  }, [veics, mapaOk, selId, filtro])

  // 5) veículo escolhido: centraliza e busca o trajeto do dia
  React.useEffect(() => {
    const m = mapa.current; const v = veics?.find(x => x.id === selId)
    if (m && mapaOk && v?.geom) m.view.goTo({ center: [v.geom.x, v.geom.y], zoom: Math.max(m.view.zoom, 15) }).catch(() => {})
  }, [selId, mapaOk]) // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => {
    if (!url || !selId) { setTraj(null); return }
    let vivo = true
    const ini = `${diaTraj} 03:00:00`; const fim = `${somaDia(diaTraj, 1)} 03:00:00` // dia de Brasília (UTC−3)
    rest(`${url}/1/query`, { where: `veiculo_id = '${selId.replace(/'/g, "''")}' AND posicao_em >= timestamp '${ini}' AND posicao_em < timestamp '${fim}'`, outFields: 'posicao_em,velocidade', orderByFields: 'posicao_em ASC', returnGeometry: 'true', outSR: 102100, resultRecordCount: 2000 })
      .then(r => { if (vivo) setTraj({ id: selId, dia: diaTraj, pts: (r.features || []).filter((f: any) => f.geometry?.x !== undefined).map((f: any) => ({ x: f.geometry.x, y: f.geometry.y, em: Number(f.attributes?.posicao_em), vel: f.attributes?.velocidade ?? null })) }) })
      .catch(() => { if (vivo) setTraj({ id: selId, dia: diaTraj, pts: [] }) })
    return () => { vivo = false }
  }, [url, selId, diaTraj, veics])
  React.useEffect(() => {
    const m = mapa.current; if (!m || !mapaOk) return
    m.glTraj.removeAll()
    if (!traj || traj.id !== selId || !traj.pts.length) return
    const sr = { wkid: 102100 }
    if (traj.pts.length > 1) {
      const geometry = { type: 'polyline', paths: [traj.pts.map(p => [p.x, p.y])], spatialReference: sr }
      m.glTraj.add(new m.Graphic({ geometry, symbol: { type: 'simple-line', color: [255, 255, 255, 0.9], width: 6 } }))
      m.glTraj.add(new m.Graphic({ geometry, symbol: { type: 'simple-line', color: [31, 59, 77, 0.95], width: 3, style: 'short-dash' } }))
    }
    traj.pts.forEach((p, i) => {
      const prim = i === 0
      m.glTraj.add(new m.Graphic({ geometry: { type: 'point', x: p.x, y: p.y, spatialReference: sr }, symbol: { type: 'simple-marker', size: prim ? 10 : 6, color: prim ? [255, 255, 255, 1] : [31, 59, 77, 0.85], outline: { color: [31, 59, 77, 1], width: prim ? 2.5 : 1 } } }))
    })
  }, [traj, mapaOk, selId])

  const contagem = (s: Sit) => (veics || []).filter(v => v.sit === s).length
  const ultimaSync = Math.max(0, ...(veics || []).map(v => v.sync || 0)) || null
  const atrasado = ultimaSync !== null && Date.now() - ultimaSync > SYNC_ATRASADO_MIN * 60000
  const lista = (veics || []).filter(v => !filtro || v.sit === filtro)
  const sel = veics?.find(v => v.id === selId) || null
  const google = (v: Veic) => {
    if (v.lat === null || v.lon === null) return
    window.open(`https://www.google.com/maps/search/?api=1&query=${Number(v.lat).toFixed(6)},${Number(v.lon).toFixed(6)}`, '_blank')
  }
  const km = (() => { // distância aproximada do trajeto do dia (entre as posições gravadas)
    if (!traj?.pts.length || traj.pts.length < 2) return null
    let d = 0
    for (let i = 1; i < traj.pts.length; i++) { const a = traj.pts[i - 1]; const b = traj.pts[i]; const yMed = (a.y + b.y) / 2; const fator = Math.cos(2 * Math.atan(Math.exp(yMed / 6378137)) - Math.PI / 2); d += Math.hypot(b.x - a.x, b.y - a.y) * fator }
    return d / 1000
  })()

  return (
    <div className='jimu-widget vpc'>
      <style>{CSS}</style>
      <div className='vpc-top'>
        <div>
          <h2><img src={urlCarro(COR.ligado)} alt='' />Veículos das equipes</h2>
          <p>Contele Fleet · {ultimaSync ? <>última atualização às <b>{hora(ultimaSync)}</b> ({haQuanto(ultimaSync)})</> : 'aguardando dados'} · o Notebook atualiza a cada 15 min</p>
        </div>
        <div className='vpc-kpis'>
          <button type='button' className={`vpc-k ${filtro === '' ? 'on' : ''}`} style={{ '--c': T.navy } as any} onClick={() => setFiltro('')}><div className='v'>{veics ? fmt(veics.length) : '…'}</div><div className='t'>Veículos</div></button>
          {(['ligado', 'desligado', 'semSinal'] as Sit[]).map(s => (
            <button type='button' key={s} className={`vpc-k ${filtro === s ? 'on' : ''}`} style={{ '--c': COR[s] } as any} onClick={() => setFiltro(filtro === s ? '' : s)} title={`Mostrar só: ${ROT[s]}`}>
              <div className='v' style={{ color: s === 'semSinal' ? T.muted : COR[s] }}>{veics ? fmt(contagem(s)) : '…'}</div><div className='t'>{ROT[s]}</div>
            </button>
          ))}
          <button type='button' className='vpc-btn' onClick={() => carregar()} title='Ler de novo as posições'>↻ Atualizar</button>
        </div>
      </div>

      {atrasado && <div className='vpc-aviso'><b>As posições não são atualizadas desde as {hora(ultimaSync)} ({dataBR(ultimaSync)}).</b> A tarefa agendada do Notebook "Sincronizar Contele PC392" pode ter parado. Confira o histórico da tarefa no ArcGIS Online; se aparecer erro 401/403, o token da Contele venceu: gere outro na Contele e cole no Notebook.</div>}
      {erro && <div className='vpc-aviso' style={{ borderColor: '#f3c4c4', background: '#fef2f2', color: T.red }}>Erro: {erro}</div>}

      <div className='vpc-corpo'>
        <div className='vpc-card vpc-lista'>
          {procurando && <div className='vpc-vazio'>Procurando a camada de veículos…</div>}
          {!procurando && !url && <div className='vpc-vazio'>Não encontrei a camada de veículos.<br />Rode o Notebook "Sincronizar Contele PC392" no ArcGIS Online: na primeira execução ele cria a camada (tag pc392-contele).</div>}
          {url && !veics && !erro && <div className='vpc-vazio'>Carregando…</div>}
          {veics && !lista.length && <div className='vpc-vazio'>{veics.length ? 'Nenhum veículo nesta situação.' : 'A camada ainda não tem veículos.'}</div>}
          {lista.map(v => {
            const ativo = v.id === selId
            return (
              <div key={v.id}>
                <button type='button' className={`vpc-it ${ativo ? 'sel' : ''}`} onClick={() => setSelId(ativo ? null : v.id)}>
                  <img src={urlCarro(COR[v.sit])} alt='' />
                  <div className='c'>
                    <div className='l1'><span className='pl'>{v.placa}</span><span className='vpc-tag' style={{ color: v.sit === 'semSinal' ? T.muted : COR[v.sit], background: `${COR[v.sit]}1f` }}>{ROT[v.sit]}{v.sit === 'ligado' && v.velocidade !== null ? ` · ${fmt(v.velocidade)} km/h` : ''}</span></div>
                    <div className='l2'>{v.motorista ? <b>{v.motorista}</b> : 'Motorista não vinculado'}{v.modelo ? ` · ${v.modelo}` : ''}</div>
                    <div className='l3'>Posição {haQuanto(v.em)}{v.em ? ` (${hora(v.em)})` : ''}{!v.geom ? ' · sem localização' : ''}</div>
                  </div>
                </button>
                {ativo && (
                  <div className='vpc-det'>
                    <div className='g'>
                      <span>Veículo</span><div>{v.nome || v.placa}</div>
                      <span>Última posição</span><div>{v.em ? `${dataBR(v.em)} às ${hora(v.em)}` : '—'}</div>
                      <span>Trajeto do dia</span><div>{!traj || traj.id !== v.id ? 'carregando…' : traj.pts.length ? `${fmt(traj.pts.length)} posições${km !== null ? ` · ~${fmt(km, 1)} km entre elas` : ''} · ${hora(traj.pts[0].em)} a ${hora(traj.pts[traj.pts.length - 1].em)}` : 'sem posições neste dia'}</div>
                    </div>
                    <div className='a'>
                      <label style={{ fontSize: 12, color: T.muted }}>Dia do trajeto <input type='date' value={diaTraj} max={hojeISO()} onChange={e => setDiaTraj(e.target.value || hojeISO())} /></label>
                      <button type='button' className='vpc-btn' onClick={() => google(v)} disabled={v.lat === null}>📍 Google Maps</button>
                    </div>
                    <div style={{ fontSize: 11, color: T.muted }}>O trajeto liga as posições gravadas a cada 15 min (não é o caminho exato pelas ruas).</div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
        <div className='vpc-card vpc-mapa'>
          <div className='vpc-v' ref={div} />
          <div className='vpc-leg'>{(['ligado', 'desligado', 'semSinal'] as Sit[]).map(s => <span key={s}><img src={urlCarro(COR[s])} alt='' />{ROT[s]}</span>)}{sel && <span>· <b>{sel.placa}</b> selecionado</span>}</div>
        </div>
      </div>
    </div>
  )
}

export default Widget
