// `js-yaml` 은 타입 정의를 따로 싣지 않는다(@types/js-yaml 은 안 깔았다). collect.ts 가 쓰는 `load` 하나만 적는다 —
// 이것이 없으면 `tsc --noEmit` 이 그 import 를 any 로 보고 실패한다(bun 실행은 상관없다).
declare module "js-yaml" {
  export function load(text: string): unknown;
  const yaml: { load: typeof load };
  export default yaml;
}
