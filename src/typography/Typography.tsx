import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {useCurrentFrame,useDelayRender,useVideoConfig} from 'remotion';
import {activeAt,cueBounds,typographyMetrics,wrapText} from './layout';
import type {Overlay} from './layout';
import {components,defaultDesign} from './education';
import {sampleMotion} from '../skills/s04/educational-motion';
import {visualModes} from './visual-direction';

export function Typography({overlay}:{overlay:Overlay}) {
  const {width,height}=useVideoConfig();
  const frame=useCurrentFrame();
  const canvas=useRef<HTMLCanvasElement>(null);
  const loaded=useRef(false);
  const {delayRender,continueRender,cancelRender}=useDelayRender();
  const [initial]=useState(()=>delayRender('Load pinned typography fonts'));
  const [ready,setReady]=useState(false);
  useEffect(()=>{
    let disposed=false;
    const fonts=document.fonts as FontFaceSet & Set<FontFace>;
    const faces=overlay.fonts.map((f,i)=>new FontFace('AgentVideoPinned'+i,
      'url(data:font/ttf;base64,'+f.data+')'));
    Promise.all(faces.map(f=>f.load())).then(()=>{
      if(disposed)return;
      for(const face of faces)fonts.add(face);
      loaded.current=true;
      // Wait for the drawing effect to paint the first requested frame.
      setReady(true);
    }).catch(error=>{if(!disposed)cancelRender(error);});
    return ()=>{disposed=true;loaded.current=false;for(const face of faces)fonts.delete(face);};
  },[overlay.fonts,cancelRender]);
  // Paint synchronously before Chromium captures the new Remotion frame.
    useLayoutEffect(()=>{
      if(!ready||!loaded.current)return;
      try{
        const ctx=canvas.current?.getContext('2d');
        if(!ctx)throw new Error('Typography canvas unavailable');
        ctx.clearRect(0,0,width,height);
        for(const cue of overlay.cues.filter(c=>activeAt(c,frame))){
          const box=cueBounds(cue,width,height), style=typographyMetrics(cue.preset,width,height);
          const card=cue.component, design=card?.design??defaultDesign, animation=cue.motion;
          const treatment=card?.visual?visualModes[card.visual].treatment:undefined;
          const variant=card?components[card.kind]:undefined;
          const accent=design.accent??(card?.open?design.foreground:variant?.accent)??'#9ee9dc';
          const family='AgentVideoPinned'+cue.font;
          const pad=style.padding, motion=card?Math.min(1,(frame-cue.startFrame)/8):1;
          const progress=card?.progress??0;
          const compose=(scale:number)=>{
            return cue.lines.flatMap((row,index)=>{
              const small=['SPEAKER','MEANING','EXPLANATION','PRONUNCIATION','OPTION'].includes(row.role);
              const size=Math.max(Math.round(Math.min(width,height)*.034),Math.round(style.size*design.scale*scale*(small?.82:1)));
              const weight=row.role==='HEADLINE'||row.role==='WORD'||row.role==='FORMULA'?700:style.weight;
              const font=weight+' '+size+'px '+family;
              const spacing=style.spacing*scale;
              ctx.font=font;
              ctx.letterSpacing=spacing+'px';
              const measure=(text:string)=>{
                const m=ctx.measureText(text);
                return Math.max(m.width,m.actualBoundingBoxLeft+m.actualBoundingBoxRight)+4;
              };
              return wrapText(row.text,box.width-2*pad,measure).map(text=>({text,index,role:row.role,font,spacing,
                lineHeight:Math.ceil(size*1.23),highlighted:cue.highlight?.line===index||row.role==='WORD'||row.role==='FORMULA'}));
            });
          };
          let result:ReturnType<typeof compose>|undefined;
          for(const scale of card?[1,.94,.88,.82]:[1]){
            try{
              const lines=compose(scale);
              const rowLimit=card?Math.max(style.lines,cue.lines.length+1):style.lines;
              if(lines.length<=rowLimit && lines.reduce((total,l)=>total+l.lineHeight,0)+2*pad<=box.height){
                result=lines;break;
              }
            }catch(error){
              if(!(error instanceof Error)||!error.message.startsWith('Typography overflow'))throw error;
            }
          }
          if(!result)throw new Error('Typography cue exceeds safe lane after bounded scaling: '+cue.id);
          const textHeight=result.reduce((total,l)=>total+l.lineHeight,0);
          const contentTop=box.y+(box.height-textHeight)/2;
          const panelTop=treatment==='RAIL'?contentTop-pad:box.y;
          const panelHeight=treatment==='RAIL'?textHeight+2*pad:box.height;
          const signal=animation?sampleMotion(animation,frame,0,cue.lines.length):undefined;
          if(!card?.open){
            ctx.fillStyle=design.background;
            ctx.beginPath();
            ctx.roundRect(box.x,panelTop,box.width,panelHeight,card?design.radius:0);
            ctx.fill();
          }
          if(variant){
            ctx.fillStyle=accent;
            const rail=variant.shape==='bubble'?pad:0;
            const fullWidth=box.width-2*pad-rail;
            const ruler=variant.shape==='progress'?progress:1;
            const growth=signal?.channel==='progress'?signal.phase:(.35+.65*motion);
            const thickness=Math.max(2,Math.floor(pad*.16));
            if(treatment==='RAIL')ctx.fillRect(box.x+pad*.35,panelTop+pad*.45,thickness,panelHeight-pad*.9);
            else ctx.fillRect(box.x+pad+rail,box.y+pad*.48,Math.min(fullWidth,fullWidth*ruler*growth),thickness);
            if(signal?.channel==='icon'){
              ctx.beginPath();
              ctx.arc(box.x+box.width-pad*(.55+.45*signal.phase),box.y+pad*.68,pad*.20,0,2*Math.PI);
              ctx.fill();
            }
          }
          let top=contentTop;
          for(const row of result){
            const sampled=animation&&(animation.line===undefined||animation.line===row.index)?
              sampleMotion(animation,frame,row.index,cue.lines.length):undefined;
            ctx.font=row.font;
            if(!document.fonts.check(ctx.font))throw new Error('Pinned font did not load');
            ctx.letterSpacing=row.spacing+'px';
            const answerVisible=card?.answerLine===row.index&&animation!==undefined&&frame>=animation.startFrame;
            ctx.fillStyle=row.highlighted||answerVisible||row.role==='SPEAKER'||row.role==='CORRECT'?accent:
              row.role==='INCORRECT'&&!card?.open?'#ffc2bf':design.foreground;
            ctx.textAlign='left';
            const m=ctx.measureText(row.text);
            const x=(style.align==='center'?box.x+(box.width-m.width)/2:box.x+pad)+(sampled?.x??0)*pad*.33;
            const entryOffset=sampled?(sampled.y*pad*.22):card?
              Math.min(pad*.30,(box.y+box.height-top-row.lineHeight)*.35)*(1-motion)**2:0;
            const baseline=top+(row.lineHeight+m.actualBoundingBoxAscent-m.actualBoundingBoxDescent)/2+entryOffset;
            if(x-m.actualBoundingBoxLeft<box.x||x+m.actualBoundingBoxRight>box.x+box.width||
              baseline-m.actualBoundingBoxAscent<box.y||baseline+m.actualBoundingBoxDescent>box.y+box.height)
              throw new Error('Typography glyph bounds exceed safe lane: '+cue.id);
            const conceal=sampled?.channel==='rows'&&row.index>0&&sampled.phase===0;
            if(!conceal){
              ctx.save();
              ctx.globalAlpha=sampled?.opacity??1;
              if(sampled?.channel==='mask'){
                ctx.beginPath();
                ctx.rect(x-3,top,4+m.width*(.68+.32*sampled.phase),row.lineHeight);
                ctx.clip();
              }
              ctx.translate(x,baseline);
              const scale=Math.min(1,(sampled?.scale??1)+(sampled?.emphasis??0)*.04);
              ctx.scale(scale,scale);
              ctx.fillText(row.text,0,0);
              if(sampled){
                const underline=sampled.channel==='underline'||sampled.channel==='emphasis'||
                  sampled.channel==='feedback'&&row.role==='CORRECT';
                const strike=sampled.channel==='strike'||sampled.channel==='feedback'&&row.role==='INCORRECT';
                if(underline||strike){
                  ctx.fillStyle=accent;
                  const y=strike?-m.actualBoundingBoxAscent*.35:Math.max(2,m.actualBoundingBoxDescent+2);
                  ctx.fillRect(0,y,m.width*sampled.phase,Math.max(2,pad*.12));
                }
              }
              ctx.restore();
            }
            top+=row.lineHeight;
          }
        }
        continueRender(initial);
      }catch(error){cancelRender(error);}
    },[ready,frame,width,height,overlay,continueRender,cancelRender,initial]);
  return <canvas ref={canvas} width={width} height={height} style={{position:'absolute',inset:0,pointerEvents:'none'}}/>;
}
