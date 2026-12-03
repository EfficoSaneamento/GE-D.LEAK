import { React, type AllWidgetProps, DataSourceComponent, type DataSource } from 'jimu-core'
import { buscar, fmt, pct, T, S, dia, rotuloMes, dataBR, vazio, nomeDe, ehSim, type Fonte } from './pc392'

// Indicadores PC 392: comparativo mensal e ruas com mais vazamentos. useDataSources[0] = OCORRÊNCIAS. Respeita o filtro do cabeçalho.
// Usado pelo widget indicadores-pc392 e pela aba "Comparativos e ruas" do Gerencial (semKpis: esconde os 4 cartões do topo).
const CAMPOS = ['objectid', 'data_rel_v', 'endereco_vaz', 'Num_imovel_vaz', 'tipo_vaz', 'vaz_confirmado', 'vaz_repaarado', 'num_os', 'status_os']

type Visao = 'validados' | 'os' | 'reparados'
const VISOES: Array<{ id: Visao, rotulo: string, a: string, b: string, corA: string, corB: string }> = [
  { id: 'validados', rotulo: 'Apontados × Validados', a: 'Apontados', b: 'Validados', corA: S.total, corB: S.confirmado },
  { id: 'os', rotulo: 'Apontados × OS abertas', a: 'Apontados', b: 'OS abertas', corA: S.total, corB: S.osAberta },
  { id: 'reparados', rotulo: 'OS abertas × Reparados', a: 'OS abertas', b: 'Reparados', corA: S.osAberta, corB: S.reparado }
]

interface Vaz { id: number, data: any, rua: string, numero: string, tipo: string, situacao: string, cor: string, os: string }
interface Rua { nome: string, total: number, confirmados: number, vazamentos: Vaz[] }

const CSS = `
.ipc{height:100%;width:100%;overflow:hidden;background:${T.bg};font-family:"Segoe UI",Roboto,Arial,sans-serif;color:${T.text};box-sizing:border-box;padding:10px;display:flex;flex-direction:column;gap:10px}
.ipc *{box-sizing:border-box}
.ipc-kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}
.ipc-card{background:#fff;border:1px solid ${T.border};border-radius:8px;box-shadow:0 1px 3px rgba(16,24,40,.08);padding:12px 16px;min-width:0}
.ipc-kpi{border-left:4px solid var(--c)}
.ipc-kpi .t{font-size:12px;font-weight:600;letter-spacing:.04em;color:var(--c);text-transform:uppercase}
.ipc-kpi .v{font-size:28px;font-weight:700;line-height:1.2}
.ipc-kpi .s{font-size:12px;color:${T.muted}}
.ipc-main{flex:1;min-height:0;display:grid;grid-template-columns:7fr 5fr;gap:10px}
.ipc-h{font-size:13px;font-weight:700;color:${T.navy};margin:0 0 10px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}
.ipc-h small{font-weight:400;color:${T.muted};font-size:11px}
.ipc-tabs{display:flex;gap:4px;background:#eef2f5;border-radius:6px;padding:3px}
.ipc-tabs button{border:0;background:transparent;padding:5px 10px;border-radius:4px;font-size:12px;font-family:inherit;color:${T.muted};cursor:pointer}
.ipc-tabs button.on{background:#fff;color:${T.navy};font-weight:600;box-shadow:0 1px 2px rgba(16,24,40,.12)}
.ipc-col{display:flex;align-items:flex-end;gap:10px;height:calc(100% - 70px);min-height:180px;padding-top:18px}
.ipc-mes{flex:1;display:flex;flex-direction:column;align-items:center;min-width:0;height:100%}
.ipc-bars{flex:1;display:flex;align-items:flex-end;gap:3px;width:100%;justify-content:center}
.ipc-bar{width:42%;max-width:24px;border-radius:3px 3px 0 0;position:relative;min-height:2px}
.ipc-bar span{position:absolute;top:-16px;left:50%;transform:translateX(-50%);font-size:10px;color:${T.muted};white-space:nowrap}
.ipc-mes .r{font-size:11px;color:${T.muted};margin-top:4px}
.ipc-mes .p{font-size:10px;font-weight:600;color:${T.navy}}
.ipc-leg{display:flex;gap:14px;font-size:11px;color:${T.muted}}
.ipc-leg i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:4px;vertical-align:-1px}
.ipc-lista{display:flex;flex-direction:column;min-height:0}
.ipc-busca{width:100%;border:1px solid ${T.border};border-radius:6px;padding:6px 10px;font-size:12px;font-family:inherit;margin-bottom:8px}
.ipc-ruas{flex:1;overflow:auto;min-height:0}
.ipc-rua{border-bottom:1px solid #f0f3f5}
.ipc-rua>button{width:100%;display:grid;grid-template-columns:16px 1fr 90px 40px;gap:8px;align-items:center;background:none;border:0;padding:7px 4px;font-family:inherit;font-size:12px;color:${T.text};cursor:pointer;text-align:left}
.ipc-rua>button:hover{background:#f5f9fa}
.ipc-rua .n{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600}
.ipc-rua .b{height:8px;border-radius:4px;background:#eef2f5;overflow:hidden}
.ipc-rua .b div{height:100%;background:${S.total};border-radius:4px}
.ipc-rua .x{text-align:right;font-weight:700;font-variant-numeric:tabular-nums}
.ipc-vaz{display:grid;grid-template-columns:auto 1fr auto;gap:2px 10px;padding:6px 8px 6px 28px;font-size:12px;border-top:1px dashed #eef2f5}
.ipc-vaz .id{font-weight:600}
.ipc-vaz .m{color:${T.muted}}
.ipc-tag{font-size:10px;font-weight:600;border-radius:999px;padding:1px 8px;white-space:nowrap;align-self:center}
.ipc-nota{font-size:11px;color:${T.muted}}
.ipc-msg{display:flex;align-items:center;justify-content:center;height:100%;color:${T.muted};font-size:13px}
`

function situacao (oc: Fonte, l: any): [string, string] {
  if (String(l.status_os || '').toLowerCase() === 'devolvida') return ['Devolvido', S.devolvido]
  if (ehSim(oc, 'vaz_repaarado', l.vaz_repaarado)) return ['Reparado', S.reparado]
  if (ehSim(oc, 'vaz_confirmado', l.vaz_confirmado)) return ['Confirmado', S.confirmado]
  if (!vazio(l.vaz_confirmado)) return ['Não confirmado', S.naoConfirmado]
  if (!vazio(l.num_os)) return ['OS aberta', S.osAberta]
  return ['Sem OS', S.semOS]
}

function montar (oc: Fonte) {
  const temOS = oc.campos.includes('num_os')
  const meses = new Map<string, { apontados: number, validados: number, os: number, reparados: number }>()
  const ruas = new Map<string, Rua>()
  let validados = 0; let comOS = 0; let reparados = 0
  oc.linhas.forEach(l => {
    const val = !vazio(l.vaz_confirmado); const os = !vazio(l.num_os); const rep = ehSim(oc, 'vaz_repaarado', l.vaz_repaarado)
    if (val) validados++
    if (os) comOS++
    if (rep) reparados++
    const d = dia(l.data_rel_v)
    if (d) {
      const k = d.slice(0, 7)
      if (!meses.has(k)) meses.set(k, { apontados: 0, validados: 0, os: 0, reparados: 0 })
      const m = meses.get(k); m.apontados++; if (val) m.validados++; if (os) m.os++; if (rep) m.reparados++
    }
    const ruaOrig = vazio(l.endereco_vaz) ? 'Rua não informada' : String(l.endereco_vaz).trim().replace(/\s+/g, ' ')
    const chave = ruaOrig.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
    if (!ruas.has(chave)) ruas.set(chave, { nome: ruaOrig, total: 0, confirmados: 0, vazamentos: [] })
    const r = ruas.get(chave)
    r.total++
    if (ehSim(oc, 'vaz_confirmado', l.vaz_confirmado)) r.confirmados++
    const [sit, cor] = situacao(oc, l)
    r.vazamentos.push({ id: l.objectid, data: l.data_rel_v, rua: ruaOrig, numero: vazio(l.Num_imovel_vaz) ? '' : String(l.Num_imovel_vaz), tipo: nomeDe(oc, 'tipo_vaz', l.tipo_vaz), situacao: sit, cor, os: vazio(l.num_os) ? '' : String(l.num_os) })
  })
  const serie = [...meses.entries()].sort((a, b) => a[0] < b[0] ? -1 : 1).slice(-12).map(([mes, v]) => ({ mes, rotulo: rotuloMes(mes), ...v }))
  const listaRuas = [...ruas.values()].sort((a, b) => b.total - a.total || a.nome.localeCompare(b.nome))
  listaRuas.forEach(r => r.vazamentos.sort((a, b) => Number(b.data || 0) - Number(a.data || 0)))
  return { temOS, apontados: oc.linhas.length, validados, comOS, reparados, serie, ruas: listaRuas }
}

export const Indicadores = (props: AllWidgetProps<any> & { semKpis?: boolean }) => {
  const dsRef = React.useRef<DataSource | null>(null)
  const [dados, setDados] = React.useState<ReturnType<typeof montar> | null>(null)
  const [erro, setErro] = React.useState('')
  const [visao, setVisao] = React.useState<Visao>('validados')
  const [busca, setBusca] = React.useState('')
  const [aberta, setAberta] = React.useState<string>('')
  const timer = React.useRef<any>(null)
  const seq = React.useRef(0)

  const recarregar = React.useCallback(() => {
    clearTimeout(timer.current)
    timer.current = setTimeout(async () => {
      if (!dsRef.current) return
      const n = ++seq.current
      try {
        const oc = await buscar(dsRef.current, CAMPOS)
        if (n === seq.current) { setDados(montar(oc)); setErro('') }
      } catch (e) { if (n === seq.current) setErro(String((e as any)?.message || e)) }
    }, 300)
  }, [])
  React.useEffect(() => () => clearTimeout(timer.current), [])

  const uds = (props.useDataSources as any) || []
  if (!uds.length) return <div className='ipc'><style>{CSS}</style><div className='ipc-msg'>Configure a fonte de dados OCORRÊNCIAS.</div></div>

  const v = VISOES.find(x => x.id === visao)
  const valA = (m: any) => visao === 'reparados' ? m.os : m.apontados
  const valB = (m: any) => visao === 'validados' ? m.validados : visao === 'os' ? m.os : m.reparados
  const precisaOS = visao !== 'validados' && dados && !dados.temOS
  const max = dados ? Math.max(1, ...dados.serie.map(m => Math.max(valA(m), valB(m)))) : 1
  const termo = busca.trim().normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
  const ruas = dados ? dados.ruas.filter(r => !termo || r.nome.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().includes(termo)) : []
  const maxRua = Math.max(1, ...ruas.map(r => r.total))

  return (
    <div className='jimu-widget ipc'>
      <style>{CSS}</style>
      <DataSourceComponent
        useDataSource={uds[0]}
        widgetId={props.id}
        onDataSourceCreated={(ds) => { dsRef.current = ds; recarregar() }}
        onQueryRequired={() => recarregar()}
        onCreateDataSourceFailed={() => setErro('Não foi possível abrir a camada OCORRÊNCIAS.')}
      />
      {erro
        ? <div className='ipc-msg' style={{ color: T.red }}>Erro ao carregar: {erro}</div>
        : !dados
            ? <div className='ipc-msg'>Carregando indicadores…</div>
            : <>
              {!props.semKpis && <div className='ipc-kpis'>
                <div className='ipc-card ipc-kpi' style={{ '--c': S.total } as any}><div className='t'>● Apontados</div><div className='v'>{fmt(dados.apontados)}</div><div className='s'>vazamentos no filtro atual</div></div>
                <div className='ipc-card ipc-kpi' style={{ '--c': S.confirmado } as any}><div className='t'>● Validados</div><div className='v'>{fmt(dados.validados)}</div><div className='s'>{pct(dados.validados, dados.apontados)} dos apontados</div></div>
                <div className='ipc-card ipc-kpi' style={{ '--c': S.osAberta } as any}><div className='t'>● Com OS aberta</div><div className='v'>{dados.temOS ? fmt(dados.comOS) : '—'}</div><div className='s'>{dados.temOS ? `${pct(dados.comOS, dados.apontados)} dos apontados` : 'campo num_os ainda não criado'}</div></div>
                <div className='ipc-card ipc-kpi' style={{ '--c': S.reparado } as any}><div className='t'>● Reparados</div><div className='v'>{fmt(dados.reparados)}</div><div className='s'>{pct(dados.reparados, dados.apontados)} dos apontados</div></div>
              </div>}
              <div className='ipc-main'>
                <div className='ipc-card' style={{ minHeight: 0 }}>
                  <div className='ipc-h'>
                    <span>Comparativo mensal <small>por mês do apontamento</small></span>
                    <span className='ipc-tabs'>{VISOES.map(x => <button type='button' key={x.id} className={x.id === visao ? 'on' : ''} onClick={() => setVisao(x.id)}>{x.rotulo}</button>)}</span>
                  </div>
                  <div className='ipc-leg'><span><i style={{ background: v.corA }} />{v.a}</span><span><i style={{ background: v.corB }} />{v.b}</span><span>· % = {v.b.toLowerCase()} ÷ {v.a.toLowerCase()}</span></div>
                  {precisaOS
                    ? <div className='ipc-msg' style={{ height: 'calc(100% - 60px)' }}>Esta visão usa o campo <b>&nbsp;num_os&nbsp;</b>, que ainda não foi criado na camada OCORRÊNCIAS.</div>
                    : dados.serie.length
                      ? <div className='ipc-col'>
                        {dados.serie.map(m => (
                          <div className='ipc-mes' key={m.mes} title={`${m.rotulo}: ${fmt(valA(m))} ${v.a.toLowerCase()}, ${fmt(valB(m))} ${v.b.toLowerCase()}`}>
                            <div className='ipc-bars'>
                              <div className='ipc-bar' style={{ height: `${(valA(m) / max) * 100}%`, background: v.corA }}><span>{fmt(valA(m))}</span></div>
                              <div className='ipc-bar' style={{ height: `${(valB(m) / max) * 100}%`, background: v.corB }}><span>{fmt(valB(m))}</span></div>
                            </div>
                            <div className='p'>{pct(valB(m), valA(m))}</div>
                            <div className='r'>{m.rotulo}</div>
                          </div>
                        ))}
                      </div>
                      : <div className='ipc-msg'>Sem dados no filtro atual.</div>}
                </div>
                <div className='ipc-card ipc-lista'>
                  <div className='ipc-h'>Ruas com mais vazamentos <small>{fmt(ruas.length)} ruas · clique para ver os vazamentos</small></div>
                  <input className='ipc-busca' placeholder='Buscar rua…' value={busca} onChange={e => setBusca(e.target.value)} />
                  <div className='ipc-ruas'>
                    {ruas.slice(0, 300).map(r => (
                      <div className='ipc-rua' key={r.nome}>
                        <button type='button' onClick={() => setAberta(aberta === r.nome ? '' : r.nome)} title={`${r.total} vazamentos · ${r.confirmados} confirmados`}>
                          <span style={{ color: T.muted }}>{aberta === r.nome ? '▾' : '▸'}</span>
                          <span className='n'>{r.nome}</span>
                          <span className='b'><div style={{ width: `${(r.total / maxRua) * 100}%` }} /></span>
                          <span className='x'>{fmt(r.total)}</span>
                        </button>
                        {aberta === r.nome && r.vazamentos.map(z => (
                          <div className='ipc-vaz' key={z.id}>
                            <span className='id'>EF.VAZ.{z.id}</span>
                            <span className='m'>{dataBR(z.data)}{z.numero ? ` · nº ${z.numero}` : ''} · {z.tipo}{z.os ? ` · OS ${z.os}` : ''}</span>
                            <span className='ipc-tag' style={{ color: z.cor, background: `${z.cor}1a` }}>{z.situacao}</span>
                          </div>
                        ))}
                      </div>
                    ))}
                    {!ruas.length && <div className='ipc-nota'>Nenhuma rua encontrada.</div>}
                    {ruas.length > 300 && <div className='ipc-nota' style={{ padding: 6 }}>Mostrando as 300 ruas com mais vazamentos. Use a busca para achar as demais.</div>}
                  </div>
                </div>
              </div>
            </>}
    </div>
  )
}

