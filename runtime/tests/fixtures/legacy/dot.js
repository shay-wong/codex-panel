
function stored(e,t){let n=signal(scope,n=>read(e(n),t),{getServerSnapshot:()=>t,onMount(r,i){r(t)}});return n}
const definitions={orbit:{accessPolicy:`orbit`,requiresFirstPartyInference:!0},cloud:{requiresFirstPartyInference:!0}};
let capability;
capability=derived(scope,(request,{get:get})=>{let config=definitions[request.name];
if(config==null)return{isCapable:false};
let results=config.accessPolicy?[get(account)]:[];
if(config.requiresFirstPartyInference&&get(flag)){let provider=get(providerConfig);results.push({isCapable:provider===`openai`})}
return {isCapable:results.every(result=>result.isCapable)};
});
