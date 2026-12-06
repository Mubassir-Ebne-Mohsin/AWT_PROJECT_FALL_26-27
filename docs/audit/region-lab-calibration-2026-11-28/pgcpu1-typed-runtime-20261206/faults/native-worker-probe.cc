// Source only. N-API addon; capture executes on the calling JS worker's OS thread.
#include <node_api.h>
#include <windows.h>
#include <string>
#if !defined(_WIN64)
#error This source requires 64-bit Windows.
#endif
static napi_value Fail(napi_env env,const char* message){napi_throw_error(env,nullptr,message);return nullptr;}
static bool Text(napi_env env,napi_value object,const char* key,const std::string& value){napi_value v;return napi_create_string_utf8(env,value.c_str(),value.size(),&v)==napi_ok&&napi_set_named_property(env,object,key,v)==napi_ok;}
static bool Number(napi_env env,napi_value object,const char* key,DWORD value){napi_value v;return napi_create_uint32(env,value,&v)==napi_ok&&napi_set_named_property(env,object,key,v)==napi_ok;}
static unsigned long long Value(FILETIME t){return (static_cast<unsigned long long>(t.dwHighDateTime)<<32)|t.dwLowDateTime;}
static napi_value Capture(napi_env env,napi_callback_info info){
 size_t count=2;napi_value args[2];if(napi_get_cb_info(env,info,&count,args,nullptr,nullptr)!=napi_ok||count!=1)return Fail(env,"PGCPU1_THREAD_ARGUMENT");
 char challenge[65];size_t size=0;if(napi_get_value_string_utf8(env,args[0],nullptr,0,&size)!=napi_ok||size!=64||napi_get_value_string_utf8(env,args[0],challenge,sizeof(challenge),&size)!=napi_ok||size!=64)return Fail(env,"PGCPU1_THREAD_CHALLENGE");
 for(size_t i=0;i<size;i++)if(!((challenge[i]>='0'&&challenge[i]<='9')||(challenge[i]>='a'&&challenge[i]<='f')))return Fail(env,"PGCPU1_THREAD_CHALLENGE");
 LARGE_INTEGER before,through,frequency;FILETIME pc,pe,pk,pu,tc,te,tk,tu;
 if(!QueryPerformanceCounter(&before)||!QueryPerformanceFrequency(&frequency)||frequency.QuadPart<=0||!GetProcessTimes(GetCurrentProcess(),&pc,&pe,&pk,&pu)||!GetThreadTimes(GetCurrentProcess(),&tc,&te,&tk,&tu)||Value(te)!=0||!QueryPerformanceCounter(&through))return Fail(env,"PGCPU1_THREAD_QUERY");
 napi_value result;if(napi_create_object(env,&result)!=napi_ok)return Fail(env,"PGCPU1_THREAD_NAPI");
 if(!Text(env,result,"format","pgcpu1-worker-native-thread-v1")||!Text(env,result,"challenge",challenge)||!Number(env,result,"pid",GetCurrentProcessId())||!Number(env,result,"osThreadId",GetCurrentThreadId())||!Text(env,result,"creationToken",std::to_string(Value(pc)))||!Text(env,result,"threadCreationToken",std::to_string(Value(tc)))||!Text(env,result,"beforeQpc",std::to_string(before.QuadPart))||!Text(env,result,"throughQpc",std::to_string(through.QuadPart))||!Text(env,result,"frequency",std::to_string(frequency.QuadPart)))return Fail(env,"PGCPU1_THREAD_NAPI");
 return result;
}
static napi_value Init(napi_env env,napi_value exports){napi_value function;if(napi_create_function(env,"capture",NAPI_AUTO_LENGTH,Capture,nullptr,&function)!=napi_ok||napi_set_named_property(env,exports,"capture",function)!=napi_ok)return Fail(env,"PGCPU1_THREAD_NAPI");return exports;}
NAPI_MODULE(pgcpu1_runtime_thread_v1,Init)
