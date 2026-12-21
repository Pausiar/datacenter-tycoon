import { IsoViewport, ServerCutawayCanvas } from '@/render';
import {
  clusterEngine,
  compatibilityEngine,
  gridEngine,
  simEngine,
  trainingEngine,
} from '@/sim';
import { GameShell } from '@/ui';

export default function App() {
  return (
    <GameShell
      engine={simEngine}
      IsoViewport={IsoViewport}
      ServerCutawayCanvas={ServerCutawayCanvas}
      compatibilityEngine={compatibilityEngine}
      trainingEngine={trainingEngine}
      gridEngine={gridEngine}
      clusterEngine={clusterEngine}
      loadAutosaveOnMount={true}
    />
  );
}
