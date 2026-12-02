import { render } from 'preact';
import { App } from './App.tsx';
import { installDebugHandle } from './debug.ts';
import { registerServiceWorker } from './update.ts';
import './styles.css';

installDebugHandle();
registerServiceWorker();
render(<App />, document.getElementById('app')!);
