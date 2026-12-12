import { lazy, Suspense, useState } from 'react';

// The 3D engine (Three.js, building generation) loads lazily so the shell paints at once.
const GameView = lazy(() => import('./GameView.jsx'));
const FloorPlanView = lazy(() => import('./FloorPlanView.jsx'));

export default function App() {
  const [view, setView] = useState('overview');
  const [engine, setEngine] = useState(null);
  return (
    <div className="app">
      <Suspense fallback={<div className="loading">
            <b>
              PHASE<span>LINE</span>
            </b>
            Loading
          </div>}>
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
