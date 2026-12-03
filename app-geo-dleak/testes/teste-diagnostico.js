require('./registro')
global.CENARIO = {}
const d = require('C:/exb/client/your-extensions/widgets/shared-code/diagnostico-mapa.tsx')
const S = 'https://services6.arcgis.com/ORG/arcgis/rest/services/service_54092af3defc462aa66799c7dd2fb04b_form/FeatureServer'
const mapa = { operationalLayers: [
  { id: 'redes', title: 'Rede de Água (DN)', url: 'https://x/arcgis/rest/services/REDE/FeatureServer/0', layerType: 'ArcGISFeatureLayer' },
  { id: 'grp', title: 'PC 392 - DV EXTREMO NORTE II', layerType: 'GroupLayer', layers: [
    { id: 'oc', title: 'OCORRÊNCIAS', url: S + '/2', layerType: 'ArcGISFeatureLayer' },
    { id: 'den', title: 'DENSIDADE DOS VAZAMENTOS', url: S + '/2', layerType: 'ArcGISFeatureLayer', layerDefinition: { drawingInfo: { renderer: { type: 'heatmap' } } } },
    { id: 'ext', title: 'EXTENSÃO PERCORRIDA', url: S + '/1', layerType: 'ArcGISFeatureLayer' }
  ] },
  { id: 'oc2', title: 'OCORRÊNCIAS (cópia)', url: S + '/2/', layerType: 'ArcGISFeatureLayer' },
  { id: 'oc3', title: 'Só rede', url: S + '/2', layerType: 'ArcGISFeatureLayer', layerDefinition: { definitionExpression: "Local_vaz = 'rede'" } },
  { id: 'traj', title: 'Veículos - trajeto', url: 'https://x/VEIC/FeatureServer/1', layerType: 'ArcGISFeatureLayer' }
] }
let ok = true
const checa = (c, m) => { console.log((c ? 'OK   ' : 'ERRO ') + m); ok = ok && !!c }
const cs = d.achatar(mapa.operationalLayers)
checa(cs.length === 7, `achatou 7 camadas (inclui as do grupo): ${cs.length}`)
const dups = d.duplicadas(cs)
checa(dups.length === 1 && dups[0].map(c => c.id).join() === 'oc,oc2', 'duplicada = OCORRÊNCIAS + cópia (barra final ignorada); DENSIDADE (calor) e "Só rede" (filtro) não contam')
const plano = d.planoOtimizacao(cs)
const acoes = plano.map(p => `${p.c.id}:${/zoom/.test(p.acao) ? 'zoom' : 'desligar'}`).sort()
checa(acoes.join() === ['den:desligar', 'ext:zoom', 'redes:zoom', 'traj:desligar'].sort().join(), 'otimização: redes e extensão só com zoom; calor e trajeto desligados → ' + acoes.join())
// aplicar remoção como o botão faz
const alvo = new Set(d.duplicadas(d.achatar(mapa.operationalLayers)).flatMap(g => g.slice(1).map(c => c.no)))
const tirar = lst => { for (let i = lst.length - 1; i >= 0; i--) { if (alvo.has(lst[i])) lst.splice(i, 1); else if (Array.isArray(lst[i].layers)) tirar(lst[i].layers) } }
tirar(mapa.operationalLayers)
checa(!JSON.stringify(mapa).includes('"oc2"') && JSON.stringify(mapa).includes('"oc"') && d.duplicadas(d.achatar(mapa.operationalLayers)).length === 0, 'remoção tira só a cópia e mantém a original')
plano.forEach(p => p.aplicar(p.c.no))
checa(mapa.operationalLayers[0].layerDefinition.minScale === 25000 && mapa.operationalLayers[1].layers[1].visibility === false, 'ajustes gravados no JSON do mapa')
console.log(ok ? '\nTUDO OK' : '\nHÁ ERROS')
