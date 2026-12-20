class Client{
  constructor(hostId){this.hostId=hostId;this.sent=[];this.prewarmed=[]}
  createRequest(){console.debug("mcp_request_enqueued")}
  async sendRequest(method,params,options){return method==="config/read"?this.sendConfigReadRequest(params,options):this.enqueueRequest(method,params,options)}
  async sendAppServerExtensionRequest(...[method,payload,options]){
    if(method!=="turn/addUserMessage"){let{request,...extra}=payload;return this.enqueueRequest(method,{...request,...extra},options)}
    return this.enqueueRequest(method,payload,options)
  }
  async prewarmThreadStart(request,options){return await this.enqueueRequest("thread/start",request,options,request=>this.prewarmed.push(request))}
  enqueueRequest(method,params,options,dispatch){
    if(method==="thread/read")return {thread:{cwd:"/project/resumed",modelProvider:"custom"}};
    const request={method,params,options};this.sent.push(request);dispatch?.(request);return request
  }
}
