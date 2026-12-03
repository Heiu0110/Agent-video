import {AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig} from 'remotion';

export const FoundationDemo = () => {
  const frame = useCurrentFrame();
  const {durationInFrames} = useVideoConfig();
  const progress = frame / (durationInFrames - 1);
  const entrance = interpolate(frame, [0, 18], [0, 1], {
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill
      style={{
        background: 'linear-gradient(155deg, #193b45 0%, #101e2b 65%)',
        color: '#edf7f5',
        fontFamily: 'Arial, sans-serif',
        padding: 64,
        justifyContent: 'center',
      }}
    >
      <div style={{opacity: entrance, transform: `translateY(${(1 - entrance) * 24}px)`}}>
        <div style={{fontSize: 28, color: '#8fe3ce'}}>AI Video Production Studio</div>
        <div style={{fontSize: 88, fontWeight: 700, marginTop: 16}}>Agent-video</div>
        <div style={{fontSize: 32, marginTop: 12}}>Remotion Foundation</div>
      </div>
      <div
        style={{
          position: 'absolute',
          left: 64,
          right: 64,
          bottom: 96,
          height: 8,
          backgroundColor: '#35525e',
        }}
      >
        <div style={{height: '100%', width: `${progress * 100}%`, backgroundColor: '#8fe3ce'}} />
      </div>
    </AbsoluteFill>
  );
};
