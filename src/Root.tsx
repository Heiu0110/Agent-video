import {Composition} from 'remotion';
import {FoundationDemo} from './FoundationDemo';
import {defaultMotion, MotionPreview} from './skills/s04/MotionPreview';

const fps = 30;

export const Root = () => (
  <>
    <Composition
      id="FoundationDemo"
      component={FoundationDemo}
      width={720}
      height={1280}
      fps={fps}
      durationInFrames={fps * 3}
    />
    <Composition
      id="MotionPreview"
      component={MotionPreview}
      defaultProps={defaultMotion}
      width={720}
      height={1280}
      fps={fps}
      durationInFrames={1}
      calculateMetadata={({props}) => ({
        width: props.motion.canvas.width,
        height: props.motion.canvas.height,
        fps: props.motion.fpsNumerator / props.motion.fpsDenominator,
        durationInFrames: props.motion.evaluatedFrames,
      })}
    />
  </>
);
