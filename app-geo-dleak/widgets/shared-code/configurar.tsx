import { React, SessionManager } from 'jimu-core'
import { T, FONTE, rest } from './pc392'

// Configuração automática pelo próprio app, com o login de quem está usando (precisa ser dono/admin da camada e poder publicar):
// - criarCamposOcorrencias: acrescenta os campos do fluxo de OS na camada OCORRÊNCIAS (só adiciona; não altera dados).
// - criarCamadaProgramacao: cria a camada de polígonos PROGRAMAÇÃO, compartilha com os grupos do mapa, coloca no mapa
//   (o mesmo que as equipes abrem no Field Maps) e marca com a tag TAG_PROG.
// - acharProgramacao: encontra essa tabela pela tag (ninguém precisa copiar URL).

export const TAG_PROG = 'pc392-programacao'

export const CAMPOS_OS = [
  { name: 'num_os', type: 'esriFieldTypeString', alias: 'Nº da OS', length: 30 },
  { name: 'data_os', type: 'esriFieldTypeDate', alias: 'Data da OS', length: 8 },
  {
    name: 'status_os', type: 'esriFieldTypeString', alias: 'Status da OS', length: 20,
    domain: { type: 'codedValue', name: 'pc392_status_os', codedValues: [{ name: 'Aberta', code: 'aberta' }, { name: 'Devolvida', code: 'devolvida' }] }
  },
  { name: 'motivo_devolucao', type: 'esriFieldTypeString', alias: 'Motivo da devolução', length: 500 },
  { name: 'regional', type: 'esriFieldTypeString', alias: 'Regional', length: 60 }
].map(f => ({ nullable: true, editable: true, defaultValue: null, ...f }))

const CAMPOS_PROG = [
  { name: 'OBJECTID', type: 'esriFieldTypeOID', alias: 'OBJECTID', nullable: false, editable: false },
  { name: 'GlobalID', type: 'esriFieldTypeGlobalID', alias: 'GlobalID', length: 38, nullable: false, editable: false },
  { name: 'data_prog', type: 'esriFieldTypeDate', alias: 'Data programada', length: 8 },
  { name: 'equipe', type: 'esriFieldTypeString', alias: 'Equipe (líder técnico)', length: 100 },
  { name: 'subsetor', type: 'esriFieldTypeString', alias: 'Subsetor', length: 100 },
  { name: 'turno', type: 'esriFieldTypeString', alias: 'Turno', length: 20 },
  { name: 'tipo_servico', type: 'esriFieldTypeString', alias: 'Tipo de serviço', length: 50 },
  { name: 'meta_km', type: 'esriFieldTypeDouble', alias: 'Meta de km' },
  { name: 'integrantes', type: 'esriFieldTypeString', alias: 'Integrantes da equipe', length: 500 },
  { name: 'observacao', type: 'esriFieldTypeString', alias: 'Observação', length: 500 },
  { name: 'status_prog', type: 'esriFieldTypeString', alias: 'Status', length: 20 }
].map(f => ({ nullable: true, editable: true, defaultValue: null, ...f }))

const sessao = (): any => { try { return SessionManager.getInstance().getMainSession() } catch (e) { return null } }
export const portal = () => String(sessao()?.portal || '').replace(/\/+$/, '') // .../sharing/rest
const admin = (url: string) => url.replace('/rest/services/', '/rest/admin/services/')
const semBarra = (u: string) => String(u || '').replace(/\/+$/, '')

/** Acrescenta os campos que faltam em OCORRÊNCIAS. Se a camada for uma visão (view), adiciona na camada de origem e mostra na visão. */
export async function criarCamposOcorrencias (layerUrl: string, log: (s: string) => void): Promise<string[]> {
  const url = semBarra(layerUrl)
  const m = /^(.*\/FeatureServer)\/(\d+)$/.exec(url)
  if (!m) throw new Error('URL da camada inesperada')
  const [, svc, id] = m
  const camada = await rest(url, {})
  const faltam = CAMPOS_OS.filter(f => !(camada.fields || []).some((x: any) => x.name.toLowerCase() === f.name))
  if (!faltam.length) { log('Os campos já existem.'); return [] }
  const info = await rest(svc, {})
  if (info.isView) {
    log('A camada é uma visão: adicionando os campos na camada de origem…')
    const src = await rest(`${svc}/sources`, {})
    const origem = semBarra(src.services?.[0]?.url || '')
    if (!origem) throw new Error('não encontrei a camada de origem da visão')
    const camadaOrigem = await rest(`${origem}/${id}`, {})
    const faltamOrigem = faltam.filter(f => !(camadaOrigem.fields || []).some((x: any) => x.name.toLowerCase() === f.name))
    if (faltamOrigem.length) await rest(`${admin(origem)}/${id}/addToDefinition`, { addToDefinition: JSON.stringify({ fields: faltamOrigem }) })
    log('Mostrando os campos novos na visão…')
    try { await rest(`${admin(svc)}/${id}/updateDefinition`, { updateDefinition: JSON.stringify({ fields: faltam.map(f => ({ name: f.name, visible: true })) }) }) } catch (e) { /* conferido abaixo */ }
  } else {
    log('Adicionando os campos…')
    await rest(`${admin(svc)}/${id}/addToDefinition`, { addToDefinition: JSON.stringify({ fields: faltam }) })
  }
  const depois = await rest(url, {})
  const ainda = faltam.filter(f => !(depois.fields || []).some((x: any) => x.name.toLowerCase() === f.name))
  if (ainda.length) throw new Error(`os campos ${ainda.map(f => f.name).join(', ')} foram criados na origem, mas não aparecem na visão. No ArcGIS Online, abra o item da visão → Visualização → Campos e marque-os como visíveis.`)
  return faltam.map(f => f.name)
}

/** Camadas de referência (setores, plantas/quadrículas, DM das redes): vêm do "Mapa de Despachante PC 392" (Workforce).
 *  Copia para o mapa do app as camadas operacionais desse mapa, menos as do Workforce (atribuições/trabalhadores) e as
 *  que já existem. Precisa ser dono do mapa do app (ou administrador). Devolve os títulos copiados. */
export const ehCamadaReferencia = (titulo: string) => /setor|planta|quadr|\bdm\b|distrito|rede|zona|subsetor/i.test(titulo || '')
const ehWorkforce = (l: any) => /assignment|atribui|worker|trabalhador|dispatcher|despachante|workforce/i.test(`${l.title || ''} ${l.url || ''}`)
export async function importarCamadasDespachante (webmapAlvo: string, log: (s: string) => void = () => {}): Promise<string[]> {
  const p = portal(); if (!p) throw new Error('sem login do ArcGIS')
  log('Procurando o Mapa de Despachante PC 392…')
  const r = await rest(`${p}/search`, { q: 'title:"Despachante" AND title:"392" AND type:"Web Map"', num: 10 })
  const origem = (r.results || []).find((x: any) => /despachante/i.test(x.title) && /392/.test(x.title))
  if (!origem) throw new Error('não encontrei o "Mapa de Despachante PC 392" (verifique se ele está compartilhado com você)')
  const [dOrigem, itemAlvo, dAlvo] = await Promise.all([rest(`${p}/content/items/${origem.id}/data`, {}), rest(`${p}/content/items/${webmapAlvo}`, {}), rest(`${p}/content/items/${webmapAlvo}/data`, {})])
  const urls = new Set((dAlvo.operationalLayers || []).flatMap((l: any) => [l.url, ...(l.layers || []).map((x: any) => x.url)]).filter(Boolean).map((u: string) => semBarra(u)))
  const titulos = new Set((dAlvo.operationalLayers || []).map((l: any) => String(l.title || '').toLowerCase()))
  const novas = (dOrigem.operationalLayers || []).filter((l: any) => !ehWorkforce(l) && !(l.url && urls.has(semBarra(l.url))) && !titulos.has(String(l.title || '').toLowerCase()))
  if (!novas.length) { log('As camadas do Mapa de Despachante já estão no mapa do app.'); return [] }
  log(`Copiando ${novas.length} camada(s) para o mapa do app…`)
  // ficam embaixo dos vazamentos (início da lista = fundo do mapa)
  dAlvo.operationalLayers = [...novas.map((l: any) => ({ ...l, id: `${l.id || 'ref'}_pc392` })), ...(dAlvo.operationalLayers || [])]
  await rest(`${p}/content/users/${encodeURIComponent(itemAlvo.owner)}/items/${webmapAlvo}/update`, { text: JSON.stringify(dAlvo) })
  return novas.map((l: any) => l.title || 'camada')
}

export function BotaoTrazerCamadas ({ webmap, onFeito }: { webmap: string, onFeito: () => void }) {
  const [st, setSt] = React.useState<'' | 'rodando' | 'erro' | 'ok'>('')
  const [msg, setMsg] = React.useState('')
  const ir = async () => {
    if (!window.confirm('Trazer para o mapa do app as camadas do "Mapa de Despachante PC 392" (Setores, Plantas/quadrículas, DM das redes…)?\n\nElas passam a aparecer em TODOS os mapas do app e na lista de camadas. As camadas do Workforce ficam de fora. Precisa ser dono do mapa PC 392 ou administrador.')) return
    setSt('rodando'); setMsg('')
    try { const t = await importarCamadasDespachante(webmap, setMsg); setSt('ok'); setMsg(t.length ? `Camadas adicionadas: ${t.join(', ')}.` : 'Nada a copiar: as camadas já estavam no mapa.'); onFeito() } catch (e) { setSt('erro'); setMsg(String((e as any)?.message || e)) }
  }
  return (
    <div className='cfg'><style>{CSS}</style>
      {st !== 'ok' && <button type='button' className='cfg-btn' onClick={ir} disabled={st === 'rodando'}>{st === 'rodando' ? 'Trazendo…' : '⚙ Trazer Setores, Plantas e DM'}</button>}
      {msg && <div className={st === 'erro' ? 'cfg-erro' : st === 'ok' ? 'cfg-ok' : 'cfg-log'}>{st === 'erro' ? `Não foi possível: ${msg}` : msg}</div>}
    </div>
  )
}

/** Acrescenta campos que faltam numa camada hospedada (ex.: "integrantes" na PROGRAMAÇÃO). Só adiciona; precisa ser dono/admin. */
export async function adicionarCampos (layerUrl: string, nomes: string[]): Promise<string[]> {
  const url = semBarra(layerUrl)
  const m = /^(.*\/FeatureServer)\/(\d+)$/.exec(url); if (!m) throw new Error('URL da camada inesperada')
  const camada = await rest(url, {})
  const faltam = CAMPOS_PROG.filter(f => nomes.includes(f.name) && !(camada.fields || []).some((x: any) => x.name.toLowerCase() === f.name.toLowerCase()))
  if (!faltam.length) return []
  await rest(`${admin(m[1])}/${m[2]}/addToDefinition`, { addToDefinition: JSON.stringify({ fields: faltam }) })
  return faltam.map(f => f.name)
}

const NOMES_PROG =['PROGRAMACAO_PC392', ...Array.from({ length: 7 }, (_, i) => `PROGRAMACAO_PC392_${i + 2}`)]
const CACHE = 'pc392_programacao_url'
/** raiz dos serviços da organização, a partir de qualquer camada do app (…/arcgis/rest/services) */
export const raizServicos = (qualquerCamada: string) => semBarra(qualquerCamada).replace(/\/[^/]+\/FeatureServer(\/.*)?$/, '')
const temCamada0 = async (svc: string) => { try { const r = await rest(`${svc}/0`, {}); return Array.isArray(r.fields) && r.fields.some((f: any) => f.name === 'data_prog') } catch (e) { return false } }

/** Procura a camada PROGRAMAÇÃO: (1) último endereço achado neste navegador, (2) direto pelo nome do serviço na organização
 *  (não depende da busca, que demora alguns minutos para indexar itens novos), (3) pela tag. Devolve …/FeatureServer/0 ou ''. */
export async function acharProgramacao (qualquerCamada = ''): Promise<string> {
  try { const c = localStorage.getItem(CACHE); if (c && await temCamada0(c.replace(/\/0$/, ''))) return c } catch (e) { /* ok */ }
  const guardar = (u: string) => { try { localStorage.setItem(CACHE, u) } catch (e) { /* ok */ } return u }
  if (qualquerCamada) {
    const raiz = raizServicos(qualquerCamada)
    for (const n of NOMES_PROG) if (await temCamada0(`${raiz}/${n}/FeatureServer`)) return guardar(`${raiz}/${n}/FeatureServer/0`)
  }
  const p = portal(); if (!p) return ''
  try {
    const r = await rest(`${p}/search`, { q: `tags:"${TAG_PROG}" AND type:"Feature Service"`, num: 5, sortField: 'created', sortOrder: 'desc' })
    for (const it of (r.results || []).filter((x: any) => x.url)) if (await temCamada0(semBarra(it.url))) return guardar(`${semBarra(it.url)}/0`)
  } catch (e) { /* ok */ }
  return ''
}

/** Cria a tabela PROGRAMAÇÃO na conta de quem clicou e compartilha como o mapa do app (webmapItemId). */
export async function criarCamadaProgramacao (webmapItemId: string, log: (s: string) => void, qualquerCamada = ''): Promise<string> {
  const p = portal(); const user = sessao()?.username
  if (!p || !user) throw new Error('não foi possível identificar o login do ArcGIS')
  // já existe (clique anterior, talvez ainda fora da busca)? reaproveita em vez de duplicar
  const ja = await acharProgramacao(qualquerCamada)
  if (ja) { log('A camada já existia: reaproveitando.'); return ja }
  const raiz = qualquerCamada ? raizServicos(qualquerCamada) : ''
  let nome = ''
  let incompleto: { svc: string, itemId: string } | null = null
  for (const n of NOMES_PROG) {
    const ok = await rest(`${p}/portals/self/isServiceNameAvailable`, { name: n, type: 'Feature Service' }).catch(() => ({ available: true }))
    if (ok.available) { nome = n; break }
    // nome em uso: serviço criado num clique anterior que parou no meio (sem a camada 0)? termina ele
    if (raiz) {
      try {
        const info = await rest(`${raiz}/${n}/FeatureServer`, {})
        if (!(info.layers || []).length && info.serviceItemId) { incompleto = { svc: `${raiz}/${n}/FeatureServer`, itemId: info.serviceItemId }; break }
      } catch (e) { /* de outra pessoa ou sem acesso: tenta o próximo nome */ }
    }
  }
  if (!nome && !incompleto) throw new Error('todos os nomes PROGRAMACAO_PC392… já estão em uso; verifique o conteúdo da organização')
  const cria = incompleto
    ? (log('Encontrei um serviço criado pela metade: completando…'), { success: true, serviceurl: incompleto.svc, itemId: incompleto.itemId })
    : (log('Criando o serviço…'), await rest(`${p}/content/users/${encodeURIComponent(user)}/createService`, {
    outputType: 'featureService',
    createParameters: JSON.stringify({
      name: nome, serviceDescription: 'Programação das inspeções - PC 392', hasStaticData: false, maxRecordCount: 2000,
      supportedQueryFormats: 'JSON', capabilities: 'Create,Delete,Query,Update,Editing', allowGeometryUpdates: true, units: 'esriMeters',
      spatialReference: { wkid: 102100, latestWkid: 3857 },
      editorTrackingInfo: { enableEditorTracking: true, enableOwnershipAccessControl: false, allowOthersToUpdate: true, allowOthersToDelete: true },
      xssPreventionInfo: { xssPreventionEnabled: true, xssPreventionRule: 'InputOnly', xssInputRule: 'rejectInvalid' }
    })
  }))
  if (!cria.success && !cria.serviceurl) throw new Error('o ArcGIS não criou o serviço (sua conta pode não ter permissão de publicar)')
  const svc = semBarra(cria.serviceurl || cria.encodedServiceURL)
  log('Criando a camada de áreas e os campos…')
  await rest(`${admin(svc)}/addToDefinition`, {
    addToDefinition: JSON.stringify({
      layers: [{
        id: 0, name: 'PROGRAMACAO', type: 'Feature Layer', geometryType: 'esriGeometryPolygon', displayField: 'equipe',
        description: 'Programação das equipes: área de trabalho por dia', objectIdField: 'OBJECTID', globalIdField: 'GlobalID',
        hasAttachments: false, htmlPopupType: 'esriServerHTMLPopupTypeAsHTMLText', hasM: false, hasZ: false,
        capabilities: 'Create,Delete,Query,Update,Editing', fields: CAMPOS_PROG, indexes: [], types: [],
        extent: { xmin: -5210000, ymin: -2730000, xmax: -5150000, ymax: -2690000, spatialReference: { wkid: 102100, latestWkid: 3857 } },
        templates: [{ name: 'Área programada', description: '', drawingTool: 'esriFeatureEditToolPolygon', prototype: { attributes: { status_prog: 'programada', turno: 'Integral' } } }],
        drawingInfo: {
          renderer: { type: 'simple', symbol: { type: 'esriSFS', style: 'esriSFSSolid', color: [31, 59, 77, 50], outline: { type: 'esriSLS', style: 'esriSLSSolid', color: [31, 59, 77, 255], width: 2 } } },
          labelingInfo: [{
            labelExpressionInfo: { expression: "$feature.equipe + TextFormatting.NewLine + Text($feature.data_prog, 'DD/MM') + ' · ' + DefaultValue($feature.turno, '')" },
            labelPlacement: 'esriServerPolygonPlacementAlwaysHorizontal', useCodedValues: true, minScale: 0, maxScale: 0,
            symbol: { type: 'esriTS', color: [31, 41, 51, 255], haloColor: [255, 255, 255, 255], haloSize: 1.5, font: { family: 'Arial', size: 10, weight: 'bold' } }
          }]
        },
        supportedQueryFormats: 'JSON', hasStaticData: false, maxRecordCount: 2000, allowGeometryUpdates: true
      }]
    })
  })
  log('Ajustando nome, tag e compartilhamento…')
  await rest(`${p}/content/users/${encodeURIComponent(user)}/items/${cria.itemId}/update`, { title: 'PROGRAMAÇÃO PC 392', tags: `${TAG_PROG},PC 392,programação`, snippet: 'Programação das inspeções (app PC 392). Criada pelo próprio app.' })
  try {
    const [g, item] = await Promise.all([rest(`${p}/content/items/${webmapItemId}/groups`, {}), rest(`${p}/content/items/${webmapItemId}`, {})])
    const grupos = [...(g.admin || []), ...(g.member || []), ...(g.other || [])].map((x: any) => x.id)
    await rest(`${p}/content/users/${encodeURIComponent(user)}/items/${cria.itemId}/share`, {
      groups: grupos.join(','), everyone: 'false', org: item.access === 'org' || item.access === 'public' ? 'true' : 'false'
    })
  } catch (e) { log('Aviso: não consegui compartilhar automaticamente; compartilhe o item com o grupo do app.') }
  log('Colocando a camada no mapa PC 392 (Field Maps)…')
  try { await adicionarAoMapa(webmapItemId, `${svc}/0`, cria.itemId) } catch (e) { log(`Aviso: não consegui colocar a camada no mapa (${(e as any)?.message || e}). Adicione-a no Map Viewer.`) }
  try { localStorage.setItem(CACHE, `${svc}/0`) } catch (e) { /* ok */ }
  return `${svc}/0`
}

/** Acrescenta a camada PROGRAMAÇÃO ao mapa do app (o mesmo que as equipes abrem no Field Maps), só com as programações
 *  de ontem em diante e não canceladas, com pop-up em português. Precisa ser dono do mapa ou administrador. */
async function adicionarAoMapa (webmapItemId: string, layerUrl: string, itemId: string) {
  const p = portal()
  const [item, dados] = await Promise.all([rest(`${p}/content/items/${webmapItemId}`, {}), rest(`${p}/content/items/${webmapItemId}/data`, {})])
  const ops: any[] = dados.operationalLayers || []
  if (ops.some(l => semBarra(l.url || '') === semBarra(layerUrl))) return
  ops.push({
    id: `programacao_pc392_${Date.now()}`, title: 'Programação das equipes', url: layerUrl, itemId, layerType: 'ArcGISFeatureLayer',
    visibility: true, opacity: 1,
    layerDefinition: { definitionExpression: "data_prog >= CURRENT_TIMESTAMP - INTERVAL '2' DAY AND (status_prog IS NULL OR status_prog <> 'cancelada')" },
    popupInfo: {
      title: '{equipe} · {turno}',
      fieldInfos: [
        { fieldName: 'data_prog', label: 'Data', visible: true, format: { dateFormat: 'shortDate' } },
        { fieldName: 'equipe', label: 'Equipe', visible: true }, { fieldName: 'subsetor', label: 'Subsetor', visible: true },
        { fieldName: 'turno', label: 'Turno', visible: true }, { fieldName: 'tipo_servico', label: 'Serviço', visible: true },
        { fieldName: 'meta_km', label: 'Meta (km)', visible: true, format: { places: 1, digitSeparator: true } },
        { fieldName: 'integrantes', label: 'Integrantes', visible: true },
        { fieldName: 'observacao', label: 'Observação', visible: true }
      ],
      popupElements: [{ type: 'fields' }], showAttachments: false
    }
  })
  dados.operationalLayers = ops
  await rest(`${p}/content/users/${encodeURIComponent(item.owner)}/items/${webmapItemId}/update`, { text: JSON.stringify(dados) })
}

// ---------- botões prontos ----------
const CSS = `
.cfg{font-family:${FONTE};font-size:12px;color:${T.text}}
.cfg-btn{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 12px;border-radius:8px;border:1px solid ${T.navy};background:${T.navy};color:#fff;font:inherit;font-size:12px;font-weight:600;cursor:pointer}
.cfg-btn:disabled{opacity:.6;cursor:wait}
.cfg-btn.sec{background:#fff;color:${T.navy}}
.cfg-log{margin-top:6px;color:${T.muted}}
.cfg-ok{margin-top:6px;color:#15803d;font-weight:600}
.cfg-erro{margin-top:6px;color:${T.red}}
`

export function BotaoCriarCampos ({ layerUrl, texto = 'Criar campos agora' }: { layerUrl: string, texto?: string }) {
  const [st, setSt] = React.useState<'' | 'rodando' | 'ok' | 'erro'>('')
  const [msg, setMsg] = React.useState('')
  const ir = async () => {
    if (!window.confirm('Criar na camada OCORRÊNCIAS os campos do fluxo de OS?\n\n• num_os (Nº da OS)\n• data_os (Data da OS)\n• status_os (Aberta / Devolvida)\n• motivo_devolucao\n• regional\n\nSó acrescenta campos vazios; nenhum dado existente é alterado. Precisa que sua conta seja dona da camada (ou administradora).')) return
    setSt('rodando'); setMsg('')
    try {
      const feitos = await criarCamposOcorrencias(layerUrl, setMsg)
      setSt('ok'); setMsg(feitos.length ? `Campos criados: ${feitos.join(', ')}.` : 'Os campos já existiam.')
    } catch (e) { setSt('erro'); setMsg(String((e as any)?.message || e)) }
  }
  return (
    <div className='cfg'><style>{CSS}</style>
      {st !== 'ok' && <button type='button' className='cfg-btn' onClick={ir} disabled={st === 'rodando'}>{st === 'rodando' ? 'Criando…' : texto}</button>}
      {st === 'rodando' && msg && <div className='cfg-log'>{msg}</div>}
      {st === 'ok' && <div className='cfg-ok'>✓ {msg} <button type='button' className='cfg-btn sec' style={{ marginLeft: 6 }} onClick={() => window.location.reload()}>Recarregar o app</button></div>}
      {st === 'erro' && <div className='cfg-erro'>Não foi possível criar: {msg}</div>}
    </div>
  )
}

export function BotaoCriarProgramacao ({ webmapItemId, onCriada, qualquerCamada = '' }: { webmapItemId: string, onCriada: (url: string) => void, qualquerCamada?: string }) {
  const [st, setSt] = React.useState<'' | 'rodando' | 'erro'>('')
  const [msg, setMsg] = React.useState('')
  const ir = async () => {
    if (!window.confirm('Criar a camada "PROGRAMAÇÃO PC 392" (áreas das equipes) na sua conta do ArcGIS Online?\n\n• compartilhada com os mesmos grupos do mapa do app, com edição liberada para quem tem acesso;\n• adicionada ao mapa PC 392, para as equipes verem a área no ArcGIS Field Maps (só programações de hoje em diante).\n\nPrecisa de permissão de publicar conteúdo; para alterar o mapa, ser dono dele ou administrador.')) return
    setSt('rodando'); setMsg('')
    try { const url = await criarCamadaProgramacao(webmapItemId, setMsg, qualquerCamada); onCriada(url) } catch (e) { setSt('erro'); setMsg(String((e as any)?.message || e)) }
  }
  return (
    <div className='cfg'><style>{CSS}</style>
      <button type='button' className='cfg-btn' onClick={ir} disabled={st === 'rodando'}>{st === 'rodando' ? 'Criando…' : '⚡ Criar camada PROGRAMAÇÃO automaticamente'}</button>
      {st === 'rodando' && msg && <div className='cfg-log'>{msg}</div>}
      {st === 'erro' && <div className='cfg-erro'>Não foi possível criar: {msg}. Use o passo a passo manual abaixo.</div>}
    </div>
  )
}
