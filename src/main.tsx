import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import './index.css'

// No StrictMode: it double-invokes effects, which would build the WebGL context,
// its render targets and the 5,444-point cloud twice on every mount.
createRoot(document.getElementById('root')!).render(<App />)
