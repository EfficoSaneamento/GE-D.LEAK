// Simulação do jimu-core: React de verdade + DataSourceComponent que entrega fontes falsas (ver ../dados.js)
const React = require('react')
const ReactDOM = require('react-dom')
const dados = require('../dados')

function DataSourceComponent (props) {
  const { useDataSource, onDataSourceCreated, onSelectionChange, onDataSourceInfoChange, onQueryRequired } = props
  React.useEffect(() => {
    const ds = dados.fonte(useDataSource.dataSourceId)
    if (!ds) { props.onCreateDataSourceFailed?.(); return }
    ds._ouvintes.push({ onSelectionChange, onDataSourceInfoChange, onQueryRequired })
    onDataSourceCreated?.(ds)
  }, [useDataSource && useDataSource.dataSourceId])
  return null
}
const SessionManager = { getInstance: () => ({ getSessionByUrl: () => null, getMainSession: () => ({ portal: 'https://teste.maps.arcgis.com/sharing/rest', username: 'usuario.teste', getToken: async () => 'TOKEN' }) }) }
const paginas = []
const jimuHistory = { changePage: (p) => paginas.push(p), _paginas: paginas }
module.exports = { React, ReactDOM, DataSourceComponent, SessionManager, jimuHistory }
