import { React } from 'jimu-core'
import { loadArcGISJSAPIModules } from 'jimu-arcgis'
import { T, FONTE, fmt } from 'widgets/shared-code/pc392'

// Mapa da Programação: desenha/ajusta a área de uma programação (editar) ou mostra as áreas da semana (só leitura).
// Usa o mesmo mapa do app (webmap) como fundo. Geometrias em JSON do ArcGIS (Web Mercator).

export interface AreaOutra { geom: any, rotulo: string, cor: string }

const CSS = `
.mpa{position:relative;width:100%;height:100%;border:1px solid ${T.border};border-radius:10px;overflow:hidden;background:#eef2f5;font-family:${FONTE}}
.mpa-v{position:absolute;inset:0}
.mpa-dica{position:absolute;left:8px;bottom:8px;z-index:2;background:rgba(255,255,255,.95);border:1px solid ${T.border};border-radius:8px;padding:6px 10px;font-size:12px;color:${T.text};max-width:calc(100% - 16px);box-shadow:0 2px 8px rgba(16,24,40,.1)}
.mpa-msg{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:12px;color:${T.muted};text-align:center;padding:16px}
`
const hexRgb = (h: string, a: number) => { const n = parseInt(h.replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255, a] }

export function MapaArea ({ webmap, geom, outras = [], editar, onChange }: { webmap: string, geom?: any, outras?: AreaOutra[], editar: boolean, onChange?: (g: any | null, ha: number | null) => void }) {
  const div = React.useRef<HTMLDivElement>(null)
  const [erro, setErro] = React.useState('')
  const [ha, setHa] = React.useState<number | null>(null)
  const [tem, setTem] = React.useState(!!geom)
  const cb = React.useRef(onChange); cb.current = onChange

  React.useEffect(() => {
    let view: any = null; let sketch: any = null; let vivo = true
    loadArcGISJSAPIModules(['esri/WebMap', 'esri/views/MapView', 'esri/widgets/Sketch', 'esri/layers/GraphicsLayer', 'esri/Graphic', 'esri/geometry/geometryEngine', 'esri/widgets/LayerList', 'esri/widgets/Expand'])
      .then(([WebMap, MapView, Sketch, GraphicsLayer, Graphic, geometryEngine, LayerList, Expand]) => {
        if (!vivo || !div.current) return
        const map = new WebMap({ portalItem: { id: webmap } })
        view = new MapView({ container: div.current, map, constraints: { snapToZoom: false }, ui: { components: ['zoom'] }, popupEnabled: false })
        // lista de camadas (setores, plantas, DM das redes…) para ligar/desligar
        try { view.ui.add(new Expand({ view, content: new LayerList({ view }), expandTooltip: 'Camadas do mapa' }), 'top-left') } catch (e) { /* ok */ }
        const glOutras = new GraphicsLayer({ title: 'Outras áreas', listMode: 'hide' })
        const glEd = new GraphicsLayer({ title: 'Área', listMode: 'hide' })
        map.addMany([glOutras, glEd])
        const simb = (cor: string, forte: boolean) => ({ type: 'simple-fill', color: hexRgb(cor, forte ? 0.22 : 0.12), outline: { color: hexRgb(cor, forte ? 1 : 0.7), width: forte ? 2.5 : 1.5 } })
        const rot = (txt: string) => ({ type: 'text', text: txt, color: [31, 41, 51, 1], haloColor: [255, 255, 255, 1], haloSize: 1.5, font: { size: 10, weight: 'bold', family: 'Segoe UI' } })
        const alvo: any[] = []
        outras.forEach(o => {
          if (!o.geom?.rings) return
          const g = Graphic.fromJSON({ geometry: o.geom }); g.symbol = simb(o.cor, !editar)
          glOutras.add(g); alvo.push(g)
          if (o.rotulo) { const c = new Graphic({ geometry: g.geometry.centroid, symbol: rot(o.rotulo) }); glOutras.add(c) }
        })
        const medir = (g: any) => { try { const v = Math.abs(geometryEngine.geodesicArea(g, 'hectares')); setHa(v); return v } catch (e) { return null } }
        if (geom?.rings) {
          const g = Graphic.fromJSON({ geometry: geom }); g.symbol = simb(T.navy, true)
          glEd.add(g); alvo.unshift(g); medir(g.geometry)
        }
        view.when(() => { if (alvo.length) view.goTo(geom?.rings ? alvo[0] : alvo, { animate: false }).catch(() => {}) })
        if (editar) {
          sketch = new Sketch({
            view, layer: glEd, creationMode: 'update', availableCreateTools: ['polygon', 'rectangle'],
            visibleElements: { selectionTools: { 'lasso-selection': false, 'rectangle-selection': false }, settingsMenu: false, snappingControls: false },
            defaultCreateOptions: { mode: 'click' }
          })
          sketch.viewModel.polygonSymbol = simb(T.navy, true)
          view.ui.add(sketch, 'top-right')
          const avisar = () => {
            const g = glEd.graphics.getItemAt(glEd.graphics.length - 1)
            setTem(!!g)
            cb.current?.(g ? g.geometry.toJSON() : null, g ? medir(g.geometry) : null)
            if (!g) setHa(null)
          }
          sketch.on('create', (e: any) => {
            if (e.state !== 'complete') return
            glEd.graphics.toArray().forEach((x: any) => { if (x !== e.graphic) glEd.remove(x) }) // uma área por programação
            avisar()
          })
          sketch.on('update', (e: any) => { if (e.state === 'complete' || e.toolEventInfo?.type?.endsWith('-stop')) avisar() })
          sketch.on('delete', avisar)
        }
      })
      .catch((e: any) => { if (vivo) setErro(`Não foi possível abrir o mapa: ${e?.message || e}`) })
    return () => { vivo = false; try { sketch?.destroy() } catch (e) { /* ok */ } try { view?.destroy() } catch (e) { /* ok */ } }
  }, [webmap, editar])

  return (
    <div className='mpa'><style>{CSS}</style>
      <div className='mpa-v' ref={div} />
      {erro && <div className='mpa-msg'>{erro}</div>}
      {!erro && editar && (
        <div className='mpa-dica'>
          {tem
            ? <>Área marcada{ha !== null ? <> · <b>{fmt(ha, ha < 10 ? 2 : 1)} ha</b></> : null}. Para ajustar, clique na área e arraste os vértices.</>
            : <>Use <b>⬠</b> (ou <b>▭</b>) no canto do mapa: clique nos cantos da área e dê <b>duplo clique</b> para terminar.</>}
        </div>
      )}
    </div>
  )
}
