import { React } from 'jimu-core'
import { loadArcGISJSAPIModules } from 'jimu-arcgis'
import { T, S, FONTE } from './pc392'
import { BotaoTrazerCamadas, ehCamadaReferencia } from './configurar'
import { DiagnosticoMapa } from './diagnostico-mapa'

// Mapa padrão dos widgets do PC 392 (Gerencial, Fluxo de OS): o mesmo mapa do app, com
//  - vazamentos coloridos pela situação OU pelo tipo (Rede/Ramal/Registro… = campo Local_vaz);
//  - filtro do cabeçalho aplicado nos vazamentos, mapa de calor e extensão percorrida;
//  - lista de camadas (setores, plantas, DM das redes e as demais do mapa) para ligar/desligar;
//  - destaque de um conjunto de vazamentos (rua, planta ou um único) e clique num ponto devolvendo seus dados.

export type Sit = 'devolvido' | 'reparado' | 'confirmado' | 'naoConfirmado' | 'osAberta' | 'semOS'
export const COR_SIT: { [k in Sit]: string } = { semOS: S.semOS, osAberta: S.osAberta, confirmado: S.confirmado, reparado: S.reparado, naoConfirmado: '#94a3b8', devolvido: S.devolvido }
export const ROT_SIT = (temOS: boolean): { [k in Sit]: string } => ({ semOS: temOS ? 'Sem OS' : 'Em análise', osAberta: 'OS aberta', confirmado: 'Confirmado', reparado: 'Reparado', naoConfirmado: 'Não confirmado', devolvido: 'Reabertura (devolvido)' })

/** Cor fixa por tipo de vazamento (presa ao nome, nunca à posição no ranking). Paleta validada para daltonismo. */
const CORES_TIPO: Array<[RegExp, string]> = [[/rede/i, '#2563eb'], [/ramal/i, '#d97706'], [/registro/i, '#7c3aed'], [/cavalete/i, '#db2777'], [/hidr/i, '#0891b2']]
export const corTipo = (nome: string) => (CORES_TIPO.find(([re]) => re.test(nome || '')) || [null, '#94a3b8'])[1]

/** Ícones do monitoramento: cano quebrado (vazamento de rede em alerta) e cano remendado (reparado). */
export const SVG_CANO_QUEBRADO = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="14.5" fill="#fff" stroke="#dc2626" stroke-width="2"/><path d="M4.5 12.5h8.5l-1.6 2.2 1.6 2.3-1.2 1.5H4.5z" fill="#dc2626"/><path d="M27.5 12.5H19l1.6 2.2-1.6 2.3 1.2 1.5h7.3z" fill="#dc2626"/><path d="M14.4 7.6l1.6 2.6 1.6-2.6M12.4 9.4l1.6 1.6M19.6 9.4L18 11" stroke="#2563eb" stroke-width="1.3" fill="none" stroke-linecap="round"/><path d="M16 19.2c-.9 1.4-1.6 2.4-1.6 3.4a1.6 1.6 0 0 0 3.2 0c0-1-.7-2-1.6-3.4z" fill="#2563eb"/></svg>'
export const SVG_CANO_REMENDADO = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="14.5" fill="#fff" stroke="#15803d" stroke-width="2"/><rect x="4.5" y="12.5" width="23" height="7" rx="1.2" fill="#15803d"/><rect x="12.8" y="10" width="6.4" height="12" rx="1.4" fill="#0f766e" stroke="#fff" stroke-width="1.2"/><circle cx="16" cy="12.6" r=".9" fill="#fff"/><circle cx="16" cy="19.4" r=".9" fill="#fff"/></svg>'
const dataSvg = (svg: string) => `data:image/svg+xml;base64,${typeof btoa === 'function' ? btoa(svg) : ''}`

/** Expressão Arcade do monitoramento: vazamento de REDE (tipo contém "rede") em alerta / reparado; demais em segundo plano. */
function expressaoMonitor () {
  return `
function sim(c) { var v = $feature[c]; if (IsEmpty(v)) return false; var n = DomainName($feature, c); return Lower(Text(v)) == 'sim' || (!IsEmpty(n) && Lower(Text(n)) == 'sim') }
var n = DomainName($feature, 'Local_vaz'); var t = Lower(Text(IIf(IsEmpty(n), DefaultValue($feature.Local_vaz, ''), n)));
var rede = Find('rede', t) > -1;
if (rede && sim('vaz_repaarado')) return 'redeOk';
if (rede) return 'redeAlerta';
if (sim('vaz_repaarado')) return 'outroOk';
return 'outro';`
}

const hex = (h: string) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1] }
const marcador = (cor: string) => ({ type: 'simple-marker', size: 8, color: hex(cor), outline: { color: [255, 255, 255, 1], width: 1 } })

function expressaoSit (temOS: boolean) {
  return `
function sim(c) { var v = $feature[c]; if (IsEmpty(v)) return false; var n = DomainName($feature, c); return Lower(Text(v)) == 'sim' || (!IsEmpty(n) && Lower(Text(n)) == 'sim') }
${temOS ? "if (Lower(DefaultValue($feature.status_os, '')) == 'devolvida') return 'devolvido';" : ''}
if (sim('vaz_repaarado')) return 'reparado';
if (sim('vaz_confirmado')) return 'confirmado';
if (!IsEmpty($feature.vaz_confirmado)) return 'naoConfirmado';
${temOS ? "if (!IsEmpty($feature.num_os) && Trim(Text($feature.num_os)) != '') return 'osAberta';" : ''}
return 'semOS';`
}

const CSS = `
.mpc{position:relative;width:100%;height:100%;border-radius:10px;overflow:hidden;background:#e8edf1;font-family:${FONTE}}
.mpc-v{position:absolute;inset:0}
.mpc-cam{position:absolute;right:10px;top:10px;z-index:2;background:rgba(255,255,255,.97);border:1px solid ${T.border};border-radius:10px;padding:7px 10px;font-size:12px;display:flex;flex-direction:column;gap:5px;box-shadow:0 2px 8px rgba(16,24,40,.12)}
.mpc-cam label{display:flex;align-items:center;gap:6px;cursor:pointer;white-space:nowrap}
.mpc-cam input{accent-color:${T.navy};margin:0}
.mpc-seg{display:flex;background:#eef2f5;border-radius:7px;padding:2px;gap:2px}
.mpc-seg button{flex:1;border:0;background:none;border-radius:5px;padding:3px 8px;font:inherit;font-size:11.5px;color:${T.muted};cursor:pointer}
.mpc-seg button.on{background:#fff;color:${T.navy};font-weight:600;box-shadow:0 1px 2px rgba(16,24,40,.12)}
.mpc-ref{position:absolute;left:10px;bottom:28px;z-index:2;background:rgba(255,255,255,.97);border:1px solid ${T.border};border-radius:10px;padding:8px 10px;max-width:300px;font-size:12px;box-shadow:0 2px 8px rgba(16,24,40,.12);display:flex;flex-direction:column;gap:6px}
.mpc-ref button.x{position:absolute;right:4px;top:2px;border:0;background:none;color:${T.muted};cursor:pointer;font-size:14px}
.mpc-aj{border:0;background:none;color:${T.navy};font:inherit;font-size:11.5px;font-weight:600;cursor:pointer;text-align:left;padding:2px 0}
.mpc-msg{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:${T.muted};font-size:12px;padding:20px;text-align:center}
`

export interface PontoClicado { oid: number, endereco: string, planta: string }
interface Props {
  webmap: string
  temOS: boolean
  ocWhere?: string // filtro do cabeçalho na camada de vazamentos
  extWhere?: string // filtro do cabeçalho na extensão percorrida
  destaque?: string | null // WHERE extra dos vazamentos a destacar (rua, planta…); null = nenhum
  focoId?: number | null // um vazamento: aproxima e abre o pop-up
  tipos?: string[] // nomes de Local_vaz presentes (para a legenda do modo "tipo")
  onPonto?: (p: PontoClicado) => void
  onModo?: (m: 'sit' | 'tipo') => void
  monitor?: boolean // modo Central de Monitoramento: rede em alerta = cano quebrado, reparado = cano remendado
}

export function MapaPC392 ({ webmap, temOS, ocWhere = '1=1', extWhere = '1=1', destaque = null, focoId = null, tipos = [], onPonto, onModo, monitor = false }: Props) {
  const div = React.useRef<HTMLDivElement>(null)
  const st = React.useRef<any>({})
  const [erro, setErro] = React.useState('')
  const [pronto, setPronto] = React.useState(false)
  const [modo, setModo] = React.useState<'sit' | 'tipo'>('sit')
  const [calor, setCalor] = React.useState(false)
  const [extensao, setExtensao] = React.useState(false)
  const [semRef, setSemRef] = React.useState(false) // mapa sem setores/plantas/DM
  const [ajustar, setAjustar] = React.useState(false)
  const [versao, setVersao] = React.useState(0) // recarrega o mapa depois de trazer camadas
  const cb = React.useRef(onPonto); cb.current = onPonto
  const w = (x?: string) => (x && x !== '1=1' ? x : null)

  React.useEffect(() => {
    let vivo = true
    loadArcGISJSAPIModules(['esri/WebMap', 'esri/views/MapView', 'esri/widgets/LayerList', 'esri/widgets/Expand'])
      .then(async ([WebMap, MapView, LayerList, Expand]) => {
        if (!vivo || !div.current) return
        const map = new WebMap({ portalItem: { id: webmap } })
        const view = new MapView({ container: div.current, map, ui: { components: ['zoom'] }, constraints: { snapToZoom: false }, highlightOptions: { color: [31, 59, 77, 1], haloOpacity: 1, fillOpacity: 0.15 } })
        st.current.view = view
        await view.when(); await map.loadAll()
        // camadas: setores, plantas, DM das redes e demais ficam na lista para ligar/desligar
        try {
          const lista = new LayerList({ view, listItemCreatedFunction: (e: any) => { if (e.item.layer?.type !== 'group') e.item.panel = { content: 'legend', open: false } } })
          view.ui.add(new Expand({ view, content: lista, expandTooltip: 'Camadas do mapa', group: 'top-left' }), 'top-left')
        } catch (e) { /* lista de camadas indisponível */ }
        // Camadas identificadas pelos CAMPOS (não pela posição/endereço): o mapa pode ter mais de uma camada de vazamentos
        // (ex.: cópia vinda do Mapa de Despachante, visão do Survey123). Cores e filtro valem para todas elas.
        const fl = map.allLayers.toArray().filter((l: any) => l.type === 'feature')
        const campos = (l: any) => new Set((l.fields || []).map((f: any) => String(f.name).toLowerCase()))
        const ehVaz = (l: any) => { const c = campos(l); return c.has('vaz_confirmado') && (c.has('local_vaz') || c.has('endereco_vaz')) }
        const ehExt = (l: any) => { const c = campos(l); return c.has('km_percorrido') || c.has('data_rel_r') }
        const ehRel = (l: any) => campos(l).has('data_relatorio')
        const vazs = fl.filter(ehVaz)
        st.current.calores = vazs.filter((l: any) => l.renderer?.type === 'heatmap')
        st.current.ocs = vazs.filter((l: any) => l.renderer?.type !== 'heatmap')
        st.current.exts = fl.filter(ehExt)
        const nossas = new Set([...vazs, ...st.current.exts, ...fl.filter(ehRel)])
        // principal (consultas/destaque): a do serviço do formulário, senão a primeira
        st.current.oc = st.current.ocs.find((l: any) => /service_54092af3defc462aa66799c7dd2fb04b/.test(String(l.url || ''))) || st.current.ocs[0] || null
        st.current.calor = st.current.calores[0] || null
        st.current.ext = st.current.exts[0] || null
        setSemRef(!map.allLayers.toArray().some((l: any) => !nossas.has(l) && ehCamadaReferencia(l.title)))
        fl.filter(ehRel).forEach((l: any) => { l.visible = false })
        st.current.calores.forEach((l: any) => { l.visible = false })
        if (!st.current.oc) { setErro('Não encontrei a camada de vazamentos (OCORRÊNCIAS) no mapa.'); return }
        st.current.ocs.forEach((l: any) => { l.visible = true })
        st.current.lv = await view.whenLayerView(st.current.oc)
        view.on('click', async (ev: any) => {
          const h = await view.hitTest(ev, { include: st.current.ocs })
          const g = h.results?.[0]?.graphic
          if (!g?.attributes) return
          const camada = g.layer || st.current.oc
          const oid = g.attributes[camada.objectIdField]
          const r = await camada.queryFeatures({ objectIds: [oid], outFields: ['endereco_vaz', 'planta_v'], returnGeometry: false }).catch(() => null)
          const a = r?.features?.[0]?.attributes || {}
          cb.current?.({ oid, endereco: String(a.endereco_vaz || ''), planta: String(a.planta_v || '') })
        })
        if (vivo) setPronto(true)
      })
      .catch((e: any) => { if (vivo) setErro(`Não foi possível abrir o mapa: ${e?.message || e}`) })
    return () => { vivo = false; try { st.current.hl?.remove() } catch (e) { /* ok */ } try { st.current.view?.destroy() } catch (e) { /* ok */ } }
  }, [webmap, versao])

  // cores: situação ou tipo (Local_vaz)
  React.useEffect(() => {
    if (!pronto || !st.current.oc) return
    const rot = ROT_SIT(temOS)
    const pic = (svg: string, t: number) => ({ type: 'picture-marker', url: dataSvg(svg), width: t, height: t })
    const renderer = () => monitor
      ? { type: 'unique-value', valueExpression: expressaoMonitor(), valueExpressionTitle: 'Monitoramento', uniqueValueInfos: [
          { value: 'redeAlerta', label: 'Vazamento de rede (em alerta)', symbol: pic(SVG_CANO_QUEBRADO, 24) },
          { value: 'redeOk', label: 'Vazamento de rede reparado', symbol: pic(SVG_CANO_REMENDADO, 20) },
          { value: 'outroOk', label: 'Outros reparados', symbol: { type: 'simple-marker', size: 5, color: [21, 128, 61, 0.55], outline: { color: [255, 255, 255, 0.8], width: 0.5 } } },
          { value: 'outro', label: 'Outros vazamentos', symbol: { type: 'simple-marker', size: 5, color: [100, 116, 139, 0.45], outline: { color: [255, 255, 255, 0.8], width: 0.5 } } }
        ], defaultSymbol: marcador('#94a3b8') }
      : modo === 'sit'
      ? { type: 'unique-value', valueExpression: expressaoSit(temOS), valueExpressionTitle: 'Situação', uniqueValueInfos: (Object.keys(COR_SIT) as Sit[]).map(k => ({ value: k, label: rot[k], symbol: marcador(COR_SIT[k]) })), defaultSymbol: marcador('#94a3b8'), defaultLabel: 'Outros' }
      : { type: 'unique-value', valueExpression: "var n = DomainName($feature, 'Local_vaz'); return IIf(IsEmpty(n), DefaultValue($feature.Local_vaz, 'Não informado'), n)", valueExpressionTitle: 'Tipo de vazamento', uniqueValueInfos: tipos.map(t => ({ value: t, label: t, symbol: marcador(corTipo(t)) })), defaultSymbol: marcador('#94a3b8'), defaultLabel: 'Outros / não informado' }
    ;(st.current.ocs || [st.current.oc]).forEach((l: any) => {
      try { l.renderer = renderer() } catch (e) { /* camada sem os campos */ }
      // agrupamento (cluster) do mapa original esconderia as cores de cada ponto
      try { if (l.featureReduction) l.featureReduction = null } catch (e) { /* ok */ }
    })
    onModo?.(modo)
  }, [pronto, modo, temOS, monitor, tipos.join('|')])

  // filtro do cabeçalho
  React.useEffect(() => {
    if (!pronto) return
    const todas = (k: string) => (st.current[k] || []) as any[]
    todas('ocs').forEach(l => { l.definitionExpression = w(ocWhere) })
    todas('calores').forEach(l => { l.definitionExpression = w(ocWhere) })
    todas('exts').forEach(l => { l.definitionExpression = w(extWhere) })
  }, [pronto, ocWhere, extWhere])
  React.useEffect(() => {
    if (!pronto) return
    if (st.current.calor) st.current.calor.visible = calor
    ;(st.current.ocs || []).forEach((l: any) => { l.opacity = calor ? 0.35 : 1 })
  }, [pronto, calor])
  React.useEffect(() => { if (pronto) (st.current.exts || []).forEach((l: any) => { l.visible = extensao }) }, [pronto, extensao])

  // destaque (rua/planta) ou foco num vazamento
  React.useEffect(() => {
    if (!pronto || !st.current.oc) return
    let vivo = true
    const { oc, lv, view } = st.current
    try { st.current.hl?.remove() } catch (e) { /* ok */ }
    const f: string[] = []
    if (w(ocWhere)) f.push(`(${ocWhere})`)
    if (focoId !== null && focoId !== undefined) f.push(`${oc.objectIdField} = ${Number(focoId)}`)
    else if (destaque) f.push(`(${destaque})`)
    else return
    oc.queryFeatures({ where: f.join(' AND '), returnGeometry: true, outFields: [oc.objectIdField] })
      .then((r: any) => {
        if (!vivo || !r.features?.length) return
        st.current.hl = lv.highlight(r.features)
        const alvo = r.features.length === 1 ? { target: r.features[0].geometry, zoom: Math.max(view.zoom, 18) } : r.features
        view.goTo(alvo, { duration: 600 }).catch(() => {})
        if (focoId !== null && focoId !== undefined) { try { view.openPopup ? view.openPopup({ features: r.features, location: r.features[0].geometry }) : view.popup.open({ features: r.features, location: r.features[0].geometry }) } catch (e) { /* ok */ } }
      }).catch(() => {})
    return () => { vivo = false }
  }, [pronto, destaque, focoId, ocWhere])

  return (
    <div className='mpc'><style>{CSS}</style>
      <div className='mpc-v' ref={div} />
      {erro && <div className='mpc-msg'>{erro}</div>}
      {ajustar && <DiagnosticoMapa webmap={webmap} onFechar={mudou => { setAjustar(false); if (mudou) { setPronto(false); setVersao(v => v + 1) } }} />}
      {pronto && semRef && (
        <div className='mpc-ref'>
          <button type='button' className='x' aria-label='Fechar' onClick={() => setSemRef(false)}>×</button>
          <span>Setores, plantas e DM das redes ainda não estão neste mapa.</span>
          <BotaoTrazerCamadas webmap={webmap} onFeito={() => { setPronto(false); setVersao(v => v + 1) }} />
        </div>
      )}
      {pronto && (
        <div className='mpc-cam'>
          {!monitor && <div className='mpc-seg' role='group' aria-label='Colorir vazamentos por'>
            <button type='button' className={modo === 'sit' ? 'on' : ''} onClick={() => setModo('sit')}>Situação</button>
            <button type='button' className={modo === 'tipo' ? 'on' : ''} onClick={() => setModo('tipo')}>Tipo</button>
          </div>}
          <label><input type='checkbox' checked={calor} onChange={e => setCalor(e.target.checked)} />Mapa de calor</label>
          <button type='button' className='mpc-aj' onClick={() => setAjustar(true)}>⚙ Ajustar camadas</button>
          {st.current.ext && <label><input type='checkbox' checked={extensao} onChange={e => setExtensao(e.target.checked)} />Extensão percorrida</label>}
        </div>
      )}
    </div>
  )
}

/** WHERE para destacar vazamentos cujo campo tenha um destes valores originais ('' = vazio) */
export const whereValores = (campo: string, brutos: string[]) => `(${brutos.map(b => b ? `${campo} = '${b.replace(/'/g, "''")}'` : `(${campo} IS NULL OR ${campo} = '')`).join(' OR ')})`
