import React from 'react'
import ReactDOM from 'react-dom/client'
import './styles.css'
import './i18n'
import { App } from './app/App'

document.getElementById('boot')?.remove()
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
