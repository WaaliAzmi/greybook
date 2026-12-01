import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { setPlatform } from './platform'
import { desktopPlatform } from './platform-desktop'
import './styles/app.css'

setPlatform(desktopPlatform)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
