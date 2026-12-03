import { React, type AllWidgetProps, DataSourceComponent, type DataSource } from 'jimu-core'
import { T, S, FONTE, fmt } from 'widgets/shared-code/pc392'

// Cartão do Início: "Confirmados pelo cliente" + taxa de assertividade (confirmados ÷ apontados), no mesmo visual
// dos outros cartões. Respeita o filtro do cabeçalho. useDataSources: [0] OCORRÊNCIAS (camada).

const CSS = `
.apc{height:100%;width:100%;box-sizing:border-box;background:#fff;border:1px solid ${T.border};border-left:4px solid ${S.confirmado};border-radius:8px;box-shadow:0 1px 3px rgba(16,24,40,.10);padding:10px 14px 8px;font-family:${FONTE};color:${T.text};display:flex;flex-direction:column;justify-content:flex-start;overflow:hidden}
.apc .t{font-size:12px;font-weight:600;letter-spacing:.04em;color:${S.confirmado};text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.apc .l{display:flex;align-items:baseline;gap:12px;flex-wrap:wrap;margin-top:6px}
.apc .v{font-size:28px;font-weight:700;line-height:1.1;font-variant-numeric:tabular-nums}
.apc .a{display:inline-flex;align-items:baseline;gap:5px;font-size:13px;color:${T.muted}}
.apc .a b{font-size:18px;color:#15803d;font-variant-numeric:tabular-nums}
.apc .s{font-size:11.5px;color:${T.muted};margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
`

const Widget = (props: AllWidgetProps<any>) => {
  const uds: any[] = (props.useDataSources as any) || []
  const ds = React.useRef<DataSource | null>(null)
  const [n, setN] = React.useState<{ conf: number | null, total: number | null, validados: number | null }>({ conf: null, total: null, validados: null })
  const timer = React.useRef<any>(null)

  const contar = React.useCallback(() => {
    clearTimeout(timer.current)
    timer.current = setTimeout(async () => {
      const d: any = ds.current; if (!d?.queryCount) return
      // código do "Sim" no domínio (se não houver domínio, 'sim')
      const f = (d.getLayerDefinition?.()?.fields || []).find((x: any) => x.name === 'vaz_confirmado')
      const sims = new Set<string>(['sim', 'Sim', 'SIM'])
      ;(f?.domain?.codedValues || []).forEach((cv: any) => { if (/^sim$/i.test(String(cv.name)) || /^sim$/i.test(String(cv.code))) sims.add(String(cv.code)) })
      const lista = [...sims].map(s => `'${s.replace(/'/g, "''")}'`).join(',')
      const c = async (where: string) => { try { const r = await d.queryCount({ where }); return Number(r?.count ?? 0) } catch (e) { return null } }
      const [total, conf, validados] = await Promise.all([c('1=1'), c(`vaz_confirmado IN (${lista})`), c("vaz_confirmado IS NOT NULL AND vaz_confirmado <> ''")])
      setN({ total, conf, validados })
    }, 300)
  }, [])
  React.useEffect(() => () => clearTimeout(timer.current), [])

  const taxa = n.conf !== null && n.total ? (n.conf / n.total) * 100 : null
  const taxaVal = n.conf !== null && n.validados ? (n.conf / n.validados) * 100 : null
  return (
    <div className='jimu-widget apc' title='Taxa de assertividade = vazamentos confirmados pelo cliente ÷ vazamentos apontados (no filtro atual).'>
      <style>{CSS}</style>
      {uds[0] && <DataSourceComponent useDataSource={uds[0]} widgetId={props.id} onDataSourceCreated={(d) => { ds.current = d; contar() }} onQueryRequired={contar} onDataSourceInfoChange={contar} />}
      <div className='t'>● Confirmados pelo cliente</div>
      <div className='l'>
        <span className='v'>{n.conf === null ? '…' : fmt(n.conf)}</span>
        <span className='a'><b>{taxa === null ? '—' : `${fmt(taxa, 1)}%`}</b> de assertividade</span>
      </div>
      <div className='s'>{n.total === null ? '' : `de ${fmt(n.total)} apontados${taxaVal !== null ? ` · ${fmt(taxaVal, 1)}% entre os já validados` : ''}`}</div>
    </div>
  )
}

export default Widget
