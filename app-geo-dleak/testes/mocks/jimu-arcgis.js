// Simulação mínima da API JS do ArcGIS (mapa + desenho), só para o componente montar sem erro
const ev = () => { const h = {}; return { on: (n, f) => { (h[n] = h[n] || []).push(f); return { remove () {} } }, _emit: (n, e) => (h[n] || []).forEach(f => f(e)) } }
class Colecao { constructor () { this.itens = [] } add (g) { this.itens.push(g) } remove (g) { this.itens = this.itens.filter(x => x !== g) } getItemAt (i) { return this.itens[i] } get length () { return this.itens.length } toArray () { return [...this.itens] } }
class GraphicsLayer { constructor () { this.graphics = new Colecao() } add (g) { this.graphics.add(g) } remove (g) { this.graphics.remove(g) } removeAll () { this.graphics.itens = [] } }
class Graphic { constructor (o = {}) { Object.assign(this, o) } static fromJSON (j) { const g = new Graphic(); g.geometry = { ...j.geometry, centroid: { x: 0, y: 0 }, toJSON: () => j.geometry }; return g } }
const SVC = 'https://services6.arcgis.com/ORG/arcgis/rest/services/service_54092af3defc462aa66799c7dd2fb04b_form/FeatureServer'
class FL { constructor (o) { Object.assign(this, { type: 'feature', visible: true, opacity: 1, objectIdField: 'objectid', definitionExpression: null }, o) } async queryFeatures (q) { MOCK.consultas.push(q); return { features: [{ attributes: { objectid: 1, endereco_vaz: 'RUA A' }, geometry: { x: 0, y: 0 } }, { attributes: { objectid: 2 }, geometry: { x: 1, y: 1 } }] } } }
class WebMap {
  constructor () {
    this.camadas = []
    const F = (...n) => n.map(name => ({ name }))
    const fVaz = F('objectid', 'vaz_confirmado', 'Local_vaz', 'endereco_vaz', 'planta_v')
    this.fls = [new FL({ title: 'OCORRÊNCIAS', url: SVC, layerId: 2, renderer: { type: 'simple' }, fields: fVaz }), new FL({ title: 'DENSIDADE', url: SVC, layerId: 2, renderer: { type: 'heatmap' }, fields: fVaz }), new FL({ title: 'EXTENSÃO', url: SVC, layerId: 1, fields: F('objectid', 'km_percorrido', 'data_rel_r') }), new FL({ title: 'RELATÓRIOS', url: SVC, layerId: 0, fields: F('objectid', 'data_relatorio') }),
      new FL({ title: 'Vazamentos (cópia do despachante)', url: 'https://services6.arcgis.com/ORG/arcgis/rest/services/VISAO_DESPACHANTE/FeatureServer', layerId: 0, renderer: { type: 'simple' }, featureReduction: { type: 'cluster' }, fields: fVaz })]
    MOCK.mapa = this
    this.allLayers = { toArray: () => this.fls }
  }
  when (f) { f && f(); return Promise.resolve() }
  get layers () { return { forEach: fn => this.fls.forEach(fn) } }
  loadAll () { return Promise.resolve() }
  addMany (l) { this.camadas.push(...l) } add (l) { this.camadas.push(l) } remove () {}
}
class MapView {
  constructor (o) { Object.assign(this, ev()); this.map = o.map; this.zoom = 12; this.ui = { add () {} }; MOCK.view = this; this.popup = { open () {} } }
  when (f) { f && f(); return Promise.resolve() }
  goTo (alvo) { MOCK.goTo.push(alvo); return Promise.resolve() }
  whenLayerView () { return Promise.resolve({ highlight: (f) => { MOCK.destaques.push(f); return { remove () {} } } }) }
  hitTest () { return Promise.resolve({ results: [{ graphic: { attributes: { objectid: 1 } } }] }) }
  openPopup () {}
  destroy () {}
}
class Sketch { constructor (o) { Object.assign(this, ev()); this.viewModel = {}; this.layer = o.layer; MOCK.sketch = this } destroy () {} }
const geometryEngine = { geodesicArea: () => 12.5 }
const MOCK = { sketch: null, mapa: null, view: null, goTo: [], destaques: [], consultas: [] }
async function loadArcGISJSAPIModules (mods) {
  const mapa = { 'esri/WebMap': WebMap, 'esri/views/MapView': MapView, 'esri/widgets/Sketch': Sketch, 'esri/layers/GraphicsLayer': GraphicsLayer, 'esri/Graphic': Graphic, 'esri/geometry/geometryEngine': geometryEngine, 'esri/widgets/LayerList': class { constructor () { MOCK.listaCamadas = true } }, 'esri/widgets/Expand': class {} }
  return mods.map(m => { if (!mapa[m]) throw new Error('módulo não simulado: ' + m); return mapa[m] })
}
module.exports = { loadArcGISJSAPIModules, MOCK }
