
function providerReader(){let i=r(config,{hostId:t,cwd:n}).data;return i==null||(r(provider,e)??i.model_provider??`openai`)!==`openai`}
function settings(e,t,n,r,i){let a=cache(),l=context(e),u=((0,react.use)(hostContext),l.hostId),v=query(threadTier,e);let{serviceTierAccess:D}=account(u),O;
 const queryValue=query;
 let tModel;
 if(a[0]!==D||a[1]!==v){let t=findModel(catalog?.models,state.model),A=normalize(t,v,D),k=selected(t,A),M=options(t).filter(e=>allowed(e.value,D));O={hasManagedNewThreadSettings:false,hostId:u,serviceTierAccess:D,serviceTierSettings:{availableOptions:M,selectedServiceTier:k,serviceTierForRequest:A},setServiceTier:save};a[0]=D;a[1]=v;a[2]=O}else O=a[2];return O;
}
function wrapper(e){let l=settings(e),u,d;({serviceTierAccess:d,...u}=l);let p=async tier=>allowed(tier,d)&&u.setServiceTier(tier);return {...u,setServiceTier:p}}
