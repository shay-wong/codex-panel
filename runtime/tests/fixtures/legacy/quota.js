function h7(e){
  const options = e;
  const {threadProvider, configProvider, host = "local", text = "hello", uploading = false, disabled = false, policy = false} = options;
  const Yp = "target", Rw = "thread-provider", dT = "config", Qe = "thread";
  const Me = {get(atom) {
    if (atom === Yp) return {hostId: host, cwd: "/disposable/workspace"};
    if (atom === Rw) return threadProvider;
    if (atom === dT) return {data: {model_provider: configProvider}};
  }};

    const eT = "host", nle = "quota", RK = "work-quota", mwe = "thread-state";
    const F = atom => atom === eT ? host : true, X = () => true;
    const et=F(eT,Qe), nt=F(nle,et), Rt=X(RK)&&et===`local`;
    const ye = disabled, $e = false, it = policy ? "failed" : "idle", at = {codexErrorInfo: "misalignmentPolicyViolation"};
    const ot=it===`failed`&&at?.codexErrorInfo===`misalignmentPolicyViolation`;
    Me.get(mwe,Qe);
    (0,g7.useState)(null);
    const root = {"data-codex-composer-root": ""};

  const cn=ye||$e||ot||nt||Rt;
  const submissionState = {submitDisabled:cn,}; submissionState.submitDisabled ||= uploading || !text.trim();
  return {...submissionState, submit() {if (submissionState.submitDisabled) return false; return text;}};
}
function providerQuota(e,t,n=`fresh`){let{cwd:r,hostId:i}=e.get(Yp,t);if(i!==`local`)return null;let{data:a}=e.get(dT,{cwd:r,hostId:i});return a==null||(e.get(Rw,t)??a.model_provider??`openai`)!==`openai`?null:quotaStatus(e,n)}
