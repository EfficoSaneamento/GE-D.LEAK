import { React, ReactDOM, SessionManager } from 'jimu-core'
import { T, FONTE, rest } from './pc392'

// "Ajustar camadas do mapa": lê o mapa do app (webmap) com o login de quem usa e
//  1) lista as camadas e aponta as DUPLICADAS (mesma camada adicionada mais de uma vez) → remover;
//  2) lista as camadas do "Mapa de Despachante PC 392" que faltam no mapa do app (redes, DN…) → trazer as escolhidas;
//  3) otimiza o desempenho: linhas (extensão percorrida, redes) só a partir de um zoom, mapa de calor e trajetos desligados.
// Toda alteração mostra o que vai mudar e pede confirmação; precisa ser dono do mapa (ou administrador).

const sessao = (): any => { try { return SessionManager.getInstance().getMainSession() } catch (e) { return null } }
const portal = () => String(sessao()?.portal || '').replace(/\/+$/, '')
const norm = (u: string) => String(u || '').trim().toLowerCase().replace(/\?.*$/, '').replace(/\/+$/, '')

export interface CamadaMapa { id: string, titulo: string, caminho: string, url: string, tipo: string, visivel: boolean, calor: boolean, minScale?: number, chave: string, no: any, pai: any[] }

/** Achata as camadas do webmap (inclui as de dentro de grupos), guardando a referência para editar/remover. */
export function achatar (ops: any[], prefixo = ''): CamadaMapa[] {
  const out: CamadaMapa[] = []
  ;(ops || []).forEach((l: any) => {
    const titulo = String(l.title || l.id || 'sem nome')
    const caminho = prefixo ? `${prefixo} › ${titulo}` : titulo
    if (Array.isArray(l.layers) && (l.layerType === 'GroupLayer' || !l.url)) { out.push(...achatar(l.layers, caminho)); return }
    const url = norm(l.url)
    const calor = l.layerDefinition?.drawingInfo?.renderer?.type === 'heatmap'
    out.push({ id: String(l.id || ''), titulo, caminho, url, tipo: String(l.layerType || ''), visivel: l.visibility !== false, calor, minScale: l.layerDefinition?.minScale, chave: url ? `${url}|${calor ? 'calor' : ''}|${norm(l.layerDefinition?.definitionExpression || '')}` : '', no: l, pai: ops })
  })
  return out
}

export function duplicadas (camadas: CamadaMapa[]): CamadaMapa[][] {
  const g = new Map<string, CamadaMapa[]>()
  camadas.forEach(c => { if (c.chave) g.set(c.chave, [...(g.get(c.chave) || []), c]) })
  return [...g.values()].filter(x => x.length > 1)
}

const ehWorkforce = (c: CamadaMapa) => /assignment|atribui|worker|trabalhador|dispatcher|despachante|workforce/i.test(`${c.titulo} ${c.url}`)
// camada de vazamentos (pontos) nunca entra como "linha pesada", mesmo com "rede" no nome
const ehVazamentos = (c: CamadaMapa) => /service_54092af3defc462aa66799c7dd2fb04b(_form)?\/featureserver\/2$/.test(c.url) || /vazament|ocorr/i.test(c.titulo)
const ehLinhaPesada = (c: CamadaMapa) => /extens|percorrid|rede|adutora|\bdn\b|di[aâ]metro|tubula/i.test(c.titulo) && !ehVazamentos(c)
const ehTrajeto = (c: CamadaMapa) => /trajeto|tracking/i.test(c.titulo)

/** Plano de otimização: o que mudar em cada camada (nada é gravado aqui). */
export function planoOtimizacao (camadas: CamadaMapa[], escalaLinhas = 25000): Array<{ c: CamadaMapa, acao: string, aplicar: (l: any) => void }> {
  const p: Array<{ c: CamadaMapa, acao: string, aplicar: (l: any) => void }> = []
  camadas.forEach(c => {
    if (ehLinhaPesada(c) && (!c.minScale || c.minScale > escalaLinhas)) p.push({ c, acao: `mostrar só com zoom a partir de 1:${escalaLinhas.toLocaleString('pt-BR')}`, aplicar: l => { l.layerDefinition = { ...(l.layerDefinition || {}), minScale: escalaLinhas } } })
    if ((c.calor || ehTrajeto(c)) && c.visivel) p.push({ c, acao: 'começar desligada (liga pela lista de camadas)', aplicar: l => { l.visibility = false } })
  })
  return p
}

async function lerMapa (id: string) {
  const p = portal()
  const [item, dados] = await Promise.all([rest(`${p}/content/items/${id}`, {}), rest(`${p}/content/items/${id}/data`, {})])
  return { item, dados }
}
async function gravarMapa (item: any, dados: any) {
  await rest(`${portal()}/content/users/${encodeURIComponent(item.owner)}/items/${item.id}/update`, { text: JSON.stringify(dados) })
}
async function acharDespachante () {
  const r = await rest(`${portal()}/search`, { q: 'title:"Despachante" AND title:"392" AND type:"Web Map"', num: 10 })
  return (r.results || []).find((x: any) => /despachante/i.test(x.title) && /392/.test(x.title)) || null
}

const CSS = `
.dgm-fundo{position:fixed;inset:0;z-index:30000;background:rgba(15,23,42,.45);display:flex;align-items:flex-start;justify-content:center;padding:32px 12px;overflow:auto;font-family:${FONTE}}
.dgm{width:min(980px,100%);background:#fff;border-radius:14px;box-shadow:0 24px 60px rgba(15,23,42,.3);padding:18px 22px;color:${T.text};font-size:13px}
.dgm h3{margin:0 0 4px;font-size:17px;color:${T.navy}}
.dgm h4{margin:16px 0 6px;font-size:13px;color:${T.navy};text-transform:uppercase;letter-spacing:.04em}
.dgm p{margin:0 0 8px;color:${T.muted};font-size:12.5px}
.dgm table{width:100%;border-collapse:collapse;font-size:12px}
.dgm th{text-align:left;color:${T.muted};font-weight:600;border-bottom:1px solid ${T.border};padding:5px 6px}
.dgm td{border-bottom:1px solid #eef1f4;padding:5px 6px;vertical-align:top}
.dgm tr.dup td{background:#fff7ed}
.dgm .tag{display:inline-block;font-size:10.5px;font-weight:700;border-radius:999px;padding:1px 8px;margin-left:4px}
.dgm .b{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 12px;border-radius:8px;border:1px solid ${T.navy};background:${T.navy};color:#fff;font:inherit;font-size:12.5px;font-weight:600;cursor:pointer}
.dgm .b.sec{background:#fff;color:${T.navy};border-color:${T.border}}
.dgm .b:disabled{opacity:.5;cursor:not-allowed}
.dgm .barra{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:8px}
.dgm .msg{margin-top:10px;border-radius:8px;padding:8px 10px;font-size:12.5px}
.dgm .url{color:${T.muted};font-size:11px;word-break:break-all}
.dgm input[type=checkbox]{accent-color:${T.navy}}
`

export function DiagnosticoMapa ({ webmap, onFechar }: { webmap: string, onFechar: (mudou: boolean) => void }) {
  const [estado, setEstado] = React.useState<'carregando' | 'pronto' | 'erro'>('carregando')
  const [erro, setErro] = React.useState('')
  const [base, setBase] = React.useState<{ item: any, dados: any, camadas: CamadaMapa[] } | null>(null)
  const [desp, setDesp] = React.useState<{ titulo: string, faltando: CamadaMapa[] } | null>(null)
  const [escolhidas, setEscolhidas] = React.useState<Set<string>>(new Set())
  const [msg, setMsg] = React.useState<[string, string] | null>(null)
  const [gravando, setGravando] = React.useState(false)
  const [mudou, setMudou] = React.useState(false)

  const carregar = React.useCallback(async () => {
    setEstado('carregando'); setMsg(null)
    try {
      const { item, dados } = await lerMapa(webmap)
      const camadas = achatar(dados.operationalLayers || [])
      setBase({ item, dados, camadas })
      try {
        const d = await acharDespachante()
        if (d) {
          const { dados: dd } = await lerMapa(d.id)
          const urls = new Set(camadas.map(c => c.url).filter(Boolean)); const titulos = new Set(camadas.map(c => c.titulo.toLowerCase()))
          const faltando = achatar(dd.operationalLayers || []).filter(c => !ehWorkforce(c) && !(c.url && urls.has(c.url)) && !titulos.has(c.titulo.toLowerCase()))
          setDesp({ titulo: d.title, faltando })
          setEscolhidas(new Set(faltando.filter(c => /rede|\bdn\b|di[aâ]metro|setor|planta|quadr/i.test(c.titulo)).map(c => c.caminho)))
        } else setDesp({ titulo: '', faltando: [] })
      } catch (e) { setDesp({ titulo: '', faltando: [] }) }
      setEstado('pronto')
    } catch (e) { setErro(String((e as any)?.message || e)); setEstado('erro') }
  }, [webmap])
  React.useEffect(() => { carregar() }, [carregar])

  const dups = base ? duplicadas(base.camadas) : []
  const plano = base ? planoOtimizacao(base.camadas) : []
  const extras = dups.flatMap(g => g.slice(1)) // mantém a primeira de cada grupo

  const salvar = async (descricao: string, alterar: (dados: any) => void) => {
    if (!base || !window.confirm(`${descricao}\n\nO mapa "${base.item.title}" será alterado e todos os mapas do app passam a refletir a mudança. Continuar?`)) return
    setGravando(true); setMsg(null)
    try {
      const { item, dados } = await lerMapa(webmap) // relê para não sobrescrever mudanças feitas por outra pessoa
      alterar(dados)
      await gravarMapa(item, dados)
      setMudou(true); setMsg(['Mapa atualizado. Recarregue a página (Ctrl+Shift+R) para ver em todos os mapas.', '#15803d'])
      await carregar()
    } catch (e) { setMsg([`Não foi possível gravar: ${(e as any)?.message || e}. É preciso ser dono do mapa ou administrador.`, T.red]) } finally { setGravando(false) }
  }
  const removerDuplicadas = () => salvar(`Remover ${extras.length} camada(s) duplicada(s), mantendo a primeira de cada?`, dados => {
    const alvo = new Set(duplicadas(achatar(dados.operationalLayers || [])).flatMap(g => g.slice(1).map(c => c.no)))
    const tirar = (lst: any[]) => { for (let i = lst.length - 1; i >= 0; i--) { if (alvo.has(lst[i])) lst.splice(i, 1); else if (Array.isArray(lst[i].layers)) tirar(lst[i].layers) } }
    tirar(dados.operationalLayers || [])
  })
  const otimizar = () => salvar(`Aplicar ${plano.length} otimização(ões) de desempenho?\n\n${plano.map(x => `• ${x.c.caminho}: ${x.acao}`).join('\n')}`, dados => {
    const novo = planoOtimizacao(achatar(dados.operationalLayers || []))
    novo.forEach(x => x.aplicar(x.c.no))
  })
  const trazer = () => {
    const lista = (desp?.faltando || []).filter(c => escolhidas.has(c.caminho))
    if (!lista.length) return
    salvar(`Trazer ${lista.length} camada(s) do Mapa de Despachante?\n\n${lista.map(c => `• ${c.caminho}`).join('\n')}`, dados => {
      dados.operationalLayers = [...lista.map(c => ({ ...JSON.parse(JSON.stringify(c.no)), id: `${c.id || 'ref'}_pc392_${Date.now() % 100000}` })), ...(dados.operationalLayers || [])]
    })
  }

  return ReactDOM.createPortal(
    <div className='dgm-fundo' onMouseDown={e => { if (e.target === e.currentTarget && !gravando) onFechar(mudou) }}>
      <style>{CSS}</style>
      <div className='dgm' role='dialog' aria-label='Ajustar camadas do mapa'>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'flex-start' }}>
          <div><h3>Ajustar camadas do mapa</h3><p>{base ? <>Mapa do app: <b>{base.item.title}</b> · {base.camadas.length} camadas</> : 'Lendo o mapa…'}</p></div>
          <button type='button' className='b sec' onClick={() => onFechar(mudou)} disabled={gravando}>Fechar</button>
        </div>
        {estado === 'carregando' && <p>Carregando…</p>}
        {estado === 'erro' && <div className='msg' style={{ background: '#fef2f2', color: T.red }}>Não foi possível ler o mapa: {erro}</div>}
        {estado === 'pronto' && base && (
          <>
            <h4>1. Duplicadas {dups.length ? <span className='tag' style={{ background: '#fff7ed', color: '#b45309' }}>{extras.length} sobrando</span> : <span className='tag' style={{ background: '#ecfdf3', color: '#15803d' }}>nenhuma</span>}</h4>
            {dups.length
              ? <>
                <p>A mesma camada aparece mais de uma vez: cada cópia é desenhada de novo e deixa o mapa pesado. Fica a primeira de cada grupo.</p>
                <table><thead><tr><th>Camada</th><th>Aparece</th><th>Endereço</th></tr></thead>
                  <tbody>{dups.map((g, i) => <tr key={i} className='dup'><td>{g.map(c => <div key={c.caminho + c.id}>{c.caminho}</div>)}</td><td>{g.length}×</td><td className='url'>{g[0].url}</td></tr>)}</tbody></table>
                <div className='barra'><button type='button' className='b' disabled={gravando} onClick={removerDuplicadas}>Remover {extras.length} duplicada(s)</button></div>
              </>
              : <p>Nenhuma camada repetida no mapa.</p>}

            <h4>2. Camadas do Mapa de Despachante que faltam</h4>
            {!desp?.titulo
              ? <p>Não encontrei o "Mapa de Despachante PC 392" (ou ele não está compartilhado com você).</p>
              : desp.faltando.length
                ? <>
                  <p>De <b>{desp.titulo}</b>. Já marquei redes, DN, setores e plantas; marque ou desmarque o que quiser trazer.</p>
                  <table><thead><tr><th style={{ width: 28 }} /><th>Camada</th><th>Endereço</th></tr></thead>
                    <tbody>{desp.faltando.map(c => (
                      <tr key={c.caminho + c.id}>
                        <td><input type='checkbox' checked={escolhidas.has(c.caminho)} onChange={e => setEscolhidas(s => { const n = new Set(s); e.target.checked ? n.add(c.caminho) : n.delete(c.caminho); return n })} /></td>
                        <td>{c.caminho}</td><td className='url'>{c.url || c.tipo}</td>
                      </tr>
                    ))}</tbody></table>
                  <div className='barra'><button type='button' className='b' disabled={gravando || !escolhidas.size} onClick={trazer}>Trazer {escolhidas.size} camada(s)</button></div>
                </>
                : <p>Todas as camadas do Mapa de Despachante já estão no mapa do app.</p>}

            <h4>3. Desempenho</h4>
            {plano.length
              ? <>
                <p>Linhas (extensão percorrida, redes) desenham milhares de trechos de uma vez; com o mapa afastado elas viram um borrão e travam a navegação. Sugestão:</p>
                <table><thead><tr><th>Camada</th><th>Ajuste</th></tr></thead><tbody>{plano.map((x, i) => <tr key={i}><td>{x.c.caminho}</td><td>{x.acao}</td></tr>)}</tbody></table>
                <div className='barra'><button type='button' className='b' disabled={gravando} onClick={otimizar}>Aplicar {plano.length} ajuste(s)</button></div>
              </>
              : <p>Nada a otimizar: as camadas pesadas já aparecem só com zoom.</p>}

            <h4>Todas as camadas do mapa</h4>
            <table><thead><tr><th>Camada</th><th>Visível</th><th>Zoom mínimo</th></tr></thead>
              <tbody>{base.camadas.map((c, i) => <tr key={i} className={dups.some(g => g.includes(c)) ? 'dup' : ''}><td>{c.caminho}{c.calor && <span className='tag' style={{ background: '#f1f4f7', color: T.muted }}>calor</span>}<div className='url'>{c.url || c.tipo}</div></td><td>{c.visivel ? 'sim' : 'não'}</td><td>{c.minScale ? `1:${Number(c.minScale).toLocaleString('pt-BR')}` : '—'}</td></tr>)}</tbody></table>
            {msg && <div className='msg' style={{ background: msg[1] === '#15803d' ? '#ecfdf3' : '#fef2f2', color: msg[1] }}>{msg[0]}</div>}
          </>
        )}
      </div>
    </div>, document.body)
}
