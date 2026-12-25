import {object,requireValid} from '../skills/s01/input.ts';
import type {Json} from './runtime.ts';

export const productionProfiles=['EDUCATION_MOTION','ANIMATED_EXPLAINER_2D','QUIZ_MOTION'] as const;
type Profile=typeof productionProfiles[number];

function profile(value:Json):Profile {
  requireValid(productionProfiles.some(item=>item===value),'Unknown production profile');
  return value as Profile;
}

export function productionProfilePlan(script:string, metadata:Record<string,Json>){
  const brief=object(metadata.productionBrief??{},'Production brief');
  const direction=object(metadata.sceneProductionDirection??{},'Scene production direction');
  const configured=brief.productionProfile;
  const hasQuiz=/^\s*(?:#{1,6}\s*)?(?:quiz\b|câu hỏi\b|trắc nghiệm\b)/imu.test(script);
  const hasEducation=/\bvocabulary\b|từ vựng|ngữ pháp|\/[^/\n]*[ˈˌ][^/\n]*\//iu.test(script);
  const suggested=hasQuiz&&!hasEducation?'QUIZ_MOTION':hasEducation?'EDUCATION_MOTION':'ANIMATED_EXPLAINER_2D';
  const primary=configured===undefined?suggested:profile(configured);
  const scenes=Object.entries(object(direction.profiles??{},'Scene profile overrides')).map(([scene,value])=>{
    requireValid(/^[a-z][a-z0-9_-]*$/u.test(scene),'Invalid scene profile key');
    return {scene,profile:profile(value)};
  });
  return {primary,basis:configured===undefined?'SUGGESTED':'EXPLICIT',scenes};
}
