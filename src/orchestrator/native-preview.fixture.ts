import {sha256} from '../skills/s01/input.ts';
import {normalizeSource} from '../skills/s01/input.ts';

export function nativePreviewFixture(profile='EDUCATION_MOTION'){
  const text='A coin slides toward the mark.';
  const block=normalizeSource({key:'canonical',format:'text',locator:'canonical',originalText:text,
    sha256:sha256(text),segmentKeys:null})[0];
  const sourceKeys=[block.key],shotKey='coin-shot',frames=90;
  const shapes=[
    {key:'paper',shapes:[{type:'rect',x:0,y:0,width:720,height:1280,fill:'#F6E6CC'},
      {type:'rect',x:64,y:718,width:592,height:6,fill:'#815D43'},
      {type:'rect',x:460,y:680,width:6,height:76,fill:'#A73327'}]},
    {key:'coin',shapes:[{type:'ellipse',cx:180,cy:655,rx:60,ry:60,fill:'#DA9D37',stroke:'#62402F',strokeWidth:7},
      {type:'ellipse',cx:180,cy:655,rx:39,ry:39,fill:'#FFD884',stroke:'#9E662B',strokeWidth:4}]},
  ];
  const spp={version:'SPP-1.0',canonicalScript:text,productionBrief:{productionProfile:profile},
    sceneProductionDirection:{concept:'Coin follows one direction toward a fixed mark'},voicePlan:{},
    audioDirection:{intent:'SILENT'},captionsAndOnScreenText:{},capabilityRequirements:[],productionHandoff:{},
    sourceNotes:{nativeCreativePackage:{version:'NATIVE-CREATIVE-1.0',revision:1,scriptSha256:sha256(text),
      timing:'FIXED',limitations:[],components:[
        {id:'paper',kind:'BACKGROUND',owner:'s03',shot:shotKey,key:'paper',variant:'base',dependencies:[]},
        {id:'coin',kind:'PROP',owner:'s03',shot:shotKey,key:'coin',variant:'base',dependencies:['paper']},
        {id:'coin-slide',kind:'MOTION',owner:'s04',shot:shotKey,key:'coin',dependencies:['coin']},
        {id:'arrival-note',kind:'REVEAL',owner:'s07',shot:shotKey,key:'arrival',dependencies:['coin-slide']},
      ]}}};
  const range={startFrame:0,endFrame:frames};
  const font='r10.8e-preflight/fonts/NotoSans-Regular.ttf';
  const scope={version:'DIRECTOR-SCOPE-1.0',voice:'SILENT',spoken:[],recipes:{
    s02:{plan:{title:'Coin trajectory',scenes:[{key:'coin-scene',order:1,title:'Coin trajectory',shots:[{
      key:shotKey,sceneKey:'coin-scene',order:1,startMs:0,endMs:3000,sourceKeys,
      action:[{basis:'SOURCE',text,sourceKeys}],setting:[],camera:[{basis:'DIRECTOR_DECISION',text:'Locked camera for position comparison',sourceKeys}],
      audio:[],composition:'Coin and marker',
      framing:'Clear top lane for the arrival label',pacing:'Hold after motion',assetKeys:['coin-art'],
    }]}],assets:[{key:'coin-art',category:'ENVIRONMENT_OBJECT',requirement:'Coin and track',sourceKeys}],constraints:[],issues:[]}},
    s03:{design:{strategy:'VECTOR_FIRST',canvas:{width:720,height:1280},style:'Warm paper and ochre coin',gradients:[],
      layers:shapes.map(({key,shapes},z)=>({key,z,requirementKey:'coin-art',parentKey:null,pivot:[.25,.5],
        lock:{geometry:true,attributes:true},variants:[{key:'base',shapes}]})),
      states:[{key:'coin-state',label:'Coin at marker',shotKey,uses:shapes.map(({key})=>({layer:key,variant:'base'}))}]}},
    s04:{plan:{fpsNumerator:30,fpsDenominator:1,shots:[{shotKey,layers:[{layer:'coin',track:[
      {frame:0,pose:[0,0,0,1,1,1,1],easing:'smooth'},
      {frame:39,pose:[280,0,0,1,1,1,1],easing:'hold'},
    ]}]}]}},
    's05-draft':{edit:{timing:'SOURCE_LOCKED',audioIntent:'SILENT',fpsNumerator:30,fpsDenominator:1,totalFrames:frames,
      clips:[{id:'coin-clip',shotKey,source:range,timeline:range}],transitions:[],gaps:[],decisions:[{shotKey,
        source:range,timeline:range,category:'ACTION_REQUIRED',decision:'REJECT',actionAtRisk:'Coin arrival',
        reason:'Preserve movement and reading hold',confidence:'HIGH',timingImpact:'NONE',audioImpact:'NONE',frames:[]}]}},
    's06-provisional':{plan:{feedbackRound:1,assets:[],cues:[]}},
    s07:{profile:{container:'mp4',video:'h264',pixelFormat:'yuv420p',width:720,height:1280,fpsNumerator:30,fpsDenominator:1,
      frames,audio:'aac',sampleRate:48000,channels:2,fastStart:true,aacBitrateKbps:256},
      typography:{direction:{version:'TYPOGRAPHY-1.0',captionDelivery:'SIDECAR',protectedZones:[],
        fonts:[{file:font,sha256:'b85c38ecea8a7cfb39c24e395a4007474fa5a4fc864f6ee33309eb4948d232d5',
          source:'Project pinned Noto Sans',license:'SIL Open Font License 1.1'}],
        cues:[{id:'arrival',startFrame:43,endFrame:90,anchor:'TOP',preset:'EDUCATION_VOCABULARY',source:'Exact preview fixture',
          timing:'ESTIMATED',lines:[{text:'At the mark',role:'HEADLINE',language:'en-US'}],
          component:{kind:'SECTION_TITLE',placement:{x:.10,y:.12,width:.80,height:.18},
            design:{background:'#F6E6CC',foreground:'#35251E',accent:'#35251E',scale:.95,radius:18}},
          motion:{preset:'MASK_REVEAL',duration:10}}]}}},
  }};
  return {spp,scope,shotKey};
}
