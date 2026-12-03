import {Composition} from 'remotion';
import {FoundationDemo} from './FoundationDemo';

const fps = 30;

export const Root = () => (
  <Composition
    id="FoundationDemo"
    component={FoundationDemo}
    width={720}
    height={1280}
    fps={fps}
    durationInFrames={fps * 3}
  />
);
