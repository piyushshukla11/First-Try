import { lazy, Suspense, useState } from 'react';
import { BUILDING } from './game/layout/plan.js';

// The 3D engine (Three.js, building generation) loads lazily so the shell paints at once.
const GameView = lazy(() => import('./GameView.jsx'));
const FloorPlanView = lazy(() => import('./FloorPlanView.jsx'));

const VIEWS = [
  ['overview', 'Whole Building 3D'],
  ['fp', 'First Person'],
  ['plan', 'Floor Plan'],
];

export default function App() {
  const [view, setView] = useState('overview');
  const [engine, setEngine] = useState(null);
  const title = view === 'fp' ? 'FIRST-PERSON WALK' : view === 'plan' ? 'FLOOR PLAN' : 'WHOLE BUILDING 3D';
  return (
    <div className="app">
      <div className="topleft">
        <div className="panel brand">
          <div className="brand-row">
            <span className="brand-title">{title}</span>
            {view === 'fp' && <span className="badge">INSIDE THE BUILDING</span>}
          </div>
          <div className="brand-sub mono">{BUILDING.name} · PHASELINE</div>
        </div>
        <div className="panel switcher">
          {VIEWS.map(([id, label]) => (
            <button key={id} className={view === id ? 'on' : ''} onClick={() => setView(id)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <Suspense fallback={<div className="loading">Loading building…</div>}>
        <GameView view={view} setView={setView} onReady={setEngine} />
      </Suspense>
      {view === 'plan' && engine && (
        <Suspense fallback={null}>
          <FloorPlanView engine={engine} onWalk={() => setView('fp')} />
        </Suspense>
      )}
    </div>
  );
}
