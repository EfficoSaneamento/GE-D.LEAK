import { React, type AllWidgetProps, DataSourceComponent, type DataSource } from 'jimu-core'
import { T, FONTE, filtroAtual } from 'widgets/shared-code/pc392'

// Cabeçalho: mostra em texto o filtro que está valendo (ex.: "Data do relato de 01/11/2026 a 30/11/2026 · Regional = 'NORTE'").
// useDataSources: [0] OCORRÊNCIAS (camada principal, que recebe o filtro geral).

const CSS = `
.rfp{height:100%;width:100%;display:flex;align-items:center;gap:8px;font-family:${FONTE};font-size:12px;color:${T.muted};overflow:hidden;white-space:nowrap}
.rfp b{font-weight:600;color:${T.text};overflow:hidden;text-overflow:ellipsis}
.rfp .on{flex:none;font-size:11px;font-weight:600;border-radius:999px;padding:2px 9px;background:${T.accentSoft};color:${T.accent}}
.rfp .off{flex:none;font-size:11px;font-weight:600;border-radius:999px;padding:2px 9px;background:#f1f4f6;color:${T.muted}}
`

const Widget = (props: AllWidgetProps<any>) => {
  const uds = (props.useDataSources as any)?.[0]
  const ds = React.useRef<DataSource | null>(null)
  const [texto, setTexto] = React.useState('nenhum')

  const ler = React.useCallback(() => { setTexto(filtroAtual(ds.current)) }, [])

  if (!uds) return <div className='rfp'><style>{CSS}</style>Configure a camada OCORRÊNCIAS.</div>
  const ativo = texto !== 'nenhum'
  return (
    <div className='jimu-widget rfp' title={ativo ? `Filtro aplicado: ${texto}` : 'Nenhum filtro aplicado: mostrando todos os vazamentos'}>
      <style>{CSS}</style>
      <DataSourceComponent useDataSource={uds} widgetId={props.id}
        onDataSourceCreated={(d) => { ds.current = d; ler() }}
        onDataSourceInfoChange={ler} />
      {ativo ? <><span className='on'>Filtro ativo</span><b>{texto}</b></> : <><span className='off'>Sem filtro</span><span>mostrando todos os vazamentos</span></>}
    </div>
  )
}

export default Widget
