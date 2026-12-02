import { render } from 'preact';
import { App, session } from './App.tsx';
import { installDebugHandle } from './debug.ts';
import { registerServiceWorker } from './update.ts';
import './styles.css';

installDebugHandle();
window.AF.session = session;
registerServiceWorker();
render(<App />, document.getElementById('app')!);
