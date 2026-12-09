import React from 'react';
import {Composition} from 'remotion';
import {BlackHole, CLAP_FRAME, AFTER_CLAP} from './BlackHole';

export const Root: React.FC = () => (
  <Composition
    id="BlackHole"
    component={BlackHole}
    width={1080}
    height={1920}
    fps={30}
    durationInFrames={CLAP_FRAME + AFTER_CLAP}
  />
);
