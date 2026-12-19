import {AbsoluteFill,Composition,registerRoot,useCurrentFrame} from 'remotion';
import {defaultMotion,MotionFrame} from '../s04/MotionPreview';
import type {MotionProps} from '../s04/MotionPreview';
import {evaluateEdit} from './engine';
import type {EditMap} from './engine';
import {Typography} from '../../typography/Typography';
import type {Overlay} from '../../typography/layout';

type Props=MotionProps & {timeline:EditMap; typography?:Overlay};
const defaults:Props={...defaultMotion,timeline:{totalFrames:1,clips:[],transitions:[],gaps:[{timeline:{startFrame:0,endFrame:1},reason:'Props required'}]}};
export function EditorialPreview({motion,timeline,typography}:Props){
  const frame=useCurrentFrame();
  const active=evaluateEdit(timeline,frame);
  return <AbsoluteFill style={{backgroundColor:'#000'}}>
    {active.map((s,index)=><AbsoluteFill key={s.clipId} style={{opacity:s.opacity,
      ...(s.effect?.translatePercent===undefined?{}:{transform:`translateX(${s.effect.translatePercent}%)`})}}>
      <MotionFrame motion={motion} shot={motion.shots.find(shot=>shot.key===s.shotKey)!} frame={s.frame} namespace={`edit-${index}-`}/>
      {s.tint&&s.tint.opacity>0&&<AbsoluteFill style={{opacity:s.tint.opacity,
        background:`linear-gradient(to bottom, ${s.tint.color} 0%, ${s.tint.color} ${s.tint.falloff*50}%, transparent ${s.tint.falloff*100}%)`}}/>}
      {s.effect?.color&&<AbsoluteFill style={{backgroundColor:s.effect.color,opacity:s.effect.colorOpacity}}/>}
    </AbsoluteFill>)}
    {typography&&<Typography overlay={typography}/>}
  </AbsoluteFill>;
}
function Root(){
  return <Composition id="EditorialPreview" component={EditorialPreview} width={720} height={1280} fps={30}
    durationInFrames={1} defaultProps={defaults} calculateMetadata={({props})=>({
      width:props.motion.canvas.width,height:props.motion.canvas.height,
      durationInFrames:props.timeline.totalFrames,fps:props.motion.fpsNumerator/props.motion.fpsDenominator,
    })}/>;
}
registerRoot(Root);
