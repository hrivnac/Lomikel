'use strict';
// Runs the real TagObject.jsp scriptlet for "Tag" on a TAG collection ("create": true): an object that is
// not yet in the survey graph is added (label/lbl object, objectId, importDate) only when a fake Fink REST
// API knows it, then tagged. In-memory JanusGraph; needs a Lomikel build jar and the JanusGraph libraries
// (override with LOMIKEL_JAR / JANUSGRAPH_LIB); prints SKIP when they are absent.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const root = path.resolve(__dirname, '../../..');
const page = fs.readFileSync(path.join(root, 'src/webservice/TagObject.jsp'), 'utf8');

// Static contract checks that never need the Java libraries.
assert.match(page, /FINK_API_ZTF\s*=\s*"https:\/\/api\.ztf\.fink-portal\.org"/);
assert.match(page, /FINK_API_LSST\s*=\s*"https:\/\/api\.lsst\.fink-portal\.org"/);
assert.match(page, /addV\("object"\)\.property\("lbl", "object"\)\.property\("objectId", objectId\)\.property\("importDate", importDate\)/);
assert.match(page, /new SimpleDateFormat\("yyyy-MM-dd HH:mm:ss\.SSS"\)/, 'importDate formatted like registerOCol');
assert.match(page, /if \(create\) forward\.put\("create", true\)/, 'the flag reaches the owner WAR');
assert.doesNotMatch(page, /getParameter\(/);
const tagNames = [...new Set(fs.readFileSync(path.join(root, 'src/java/com/astrolabsoftware/FinkBrowser/Januser/TagNames.txt'), 'utf8')
  .split(/\r?\n/).map(line => line.replace(/#.*/, '').trim()).filter(name => /^[A-Za-z0-9_.-]{1,64}$/.test(name)))];
assert.ok(tagNames.length >= 1);

const lomikel = process.env.LOMIKEL_JAR || ['/disk2/agent/Lomikel-SS-Cutouts/lib/Lomikel-04.00.00x.jar']
  .find(file => fs.existsSync(file));
const janus = process.env.JANUSGRAPH_LIB || '/disk2/opt/janusgraph-full-1.0.0/lib';
const orgJson = path.join(root, 'extlib/import/org.json.jar');
if (!lomikel || !fs.existsSync(janus) || !fs.existsSync(orgJson)) {
  console.log('SKIP TagObject.jsp create runtime test: Lomikel jar / JanusGraph libraries not found (static checks passed)');
  process.exit(0);
}

const declaration = page.match(/<%!([\s\S]*?)%>\s*\n\s*<%\s*\n/)[1];
const scriptlet = [...page.matchAll(/<%[ \t]*\r?\n/g)].at(-1);
const body = page.slice(scriptlet.index + scriptlet[0].length, page.lastIndexOf('%>'));
assert.doesNotMatch(body, /<%[@!]/);
const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || path.join(os.homedir(), '.hermes/cache/scratch'), 'tag-create-jsp-'));
try {
  const imports = [...page.matchAll(/<%@ page import="([^"]+)" %>/g)].map(m => `import ${m[1]};`).join('\n');
  const java = `${imports}
import java.io.*;
public class TagCreateJspTest {
${declaration}
 static class Request {
   String method="POST", contentType="application/json", origin=null, host="fink.example", tag="1", forwarded=null; byte[] bytes;
   Request(String body) { bytes=body.getBytes(StandardCharsets.UTF_8); }
   String getMethod() { return method; }
   String getContentType() { return contentType; }
   String getHeader(String name) { return name.equals("Origin")?origin:name.equals("Host")?host:name.equals("X-Fink-Tag")?tag:name.equals("X-Fink-Tag-Forwarded")?forwarded:null; }
   long getContentLengthLong() { return bytes.length; }
   InputStream getInputStream() { return new ByteArrayInputStream(bytes); }
 }
 static class Response { int status=200; void setHeader(String k,String v) {} void setStatus(int s) {status=s;} }
 static void execute(Request request,Response response,PrintWriter out) throws Exception {
${body}
 }
 // A small HTTP fixture: records requests and answers through a handler.
 interface Handler { Object[] answer(String path, JSONObject body) throws Exception; }
 static class Fake {
   final com.sun.net.httpserver.HttpServer server; final List<String[]> requests=new java.util.concurrent.CopyOnWriteArrayList<>();
   volatile Handler handler;
   Fake(String... contexts) throws Exception {
     server=com.sun.net.httpserver.HttpServer.create(new java.net.InetSocketAddress("127.0.0.1",0),0);
     server.setExecutor(java.util.concurrent.Executors.newCachedThreadPool());
     for (String c : contexts) server.createContext(c, x -> {
       String b=new String(x.getRequestBody().readAllBytes(),StandardCharsets.UTF_8);
       requests.add(new String[]{x.getRequestURI().getPath(),b,x.getRequestMethod()});
       Object[] a;
       try { a=handler.answer(x.getRequestURI().getPath(),b.isEmpty()?new JSONObject():new JSONObject(b)); } catch (Exception e) { a=new Object[]{500,"boom",0L}; }
       try { Thread.sleep((Long)a[2]); } catch (InterruptedException e) { }
       byte[] out=((String)a[1]).getBytes(StandardCharsets.UTF_8);
       try { x.sendResponseHeaders((Integer)a[0],out.length); x.getResponseBody().write(out); } catch (Exception e) { }
       x.close();
     });
     server.start();
   }
   String url() { return "http://127.0.0.1:"+server.getAddress().getPort(); }
 }
 // Fink: ZTF objects by objectId, LSST DIA objects by diaObjectId (numbers, as the real API answers),
 // LSST Solar System objects through the reverse ssodnet resolver (strings, as the real API answers).
 static java.util.Set<String> ZTF_KNOWN=new java.util.HashSet<>(), DIA_KNOWN=new java.util.HashSet<>(), SS_KNOWN=new java.util.HashSet<>();
 static volatile int finkStatus=200; static volatile String finkBody=null; static volatile long finkDelay=0; static volatile String wrongId=null;
 static Object[] fink(String path, JSONObject q) throws Exception {
   if (finkStatus!=200 || finkBody!=null) return new Object[]{finkStatus, finkBody==null?"[]":finkBody, finkDelay};
   JSONArray rows=new JSONArray();
   if (path.equals("/api/v1/objects") && q.has("objectId")) {
     check("i:objectId".equals(q.optString("columns")) && "json".equals(q.optString("output-format")),"ZTF query "+q);
     if (ZTF_KNOWN.contains(q.getString("objectId"))) rows.put(new JSONObject().put("i:objectId",wrongId!=null?wrongId:q.getString("objectId")));
   } else if (path.equals("/api/v1/objects") && q.has("diaObjectId")) {
     check("r:diaObjectId".equals(q.optString("columns")),"DIA query "+q);
     if (DIA_KNOWN.contains(q.getString("diaObjectId"))) rows.put(new JSONObject("{\\"r:diaObjectId\\":"+(wrongId!=null?wrongId:q.getString("diaObjectId"))+"}"));
   } else if (path.equals("/api/v1/resolver")) {
     check("ssodnet".equals(q.optString("resolver")) && q.optBoolean("reverse"),"resolver query "+q);
     if (SS_KNOWN.contains(q.getString("name_or_id"))) rows.put(new JSONObject().put("r:ssObjectId",q.getString("name_or_id")).put("r:packed_primary_provisional_designation","K07V06G"));
     rows.put(new JSONObject().put("r:ssObjectId","99999").put("r:packed_primary_provisional_designation","K00A00A"));
   } else return new Object[]{404,"{}",0L};
   return new Object[]{200, rows.toString(), finkDelay};
 }
 static File bundledDir;
 static class App { InputStream getResourceAsStream(String name) throws Exception { File f=new File(bundledDir,new File(name).getName()); return f.exists()?new FileInputStream(f):null; }
   void log(String m, Throwable t) { lastLog=m; }\n   void log(String m) { } }
 static String lastLog; static App application=new App();
 static String lastBody;
 static int run(Request request) throws Exception {
   Response response=new Response();
   StringWriter writer=new StringWriter(); PrintWriter out=new PrintWriter(writer);
   execute(request,response,out); out.flush(); lastBody=writer.toString();
   return response.status;
 }
 static int tag(String id, Object create) throws Exception {
   JSONObject b=new JSONObject().put("objectId",id).put("tag",T1).put("value",1.0);
   if (create!=null) b.put("create",create);
   return run(new Request(b.toString()));
 }
 static void check(boolean okay,String msg){ if(!okay) throw new AssertionError(msg+" | last="+lastBody); }
 static void config(File dir,String name) throws Exception {
   try(FileWriter w=new FileWriter(new File(dir,name+".properties"))) { w.write("gremlin.graph=org.janusgraph.core.JanusGraphFactory\\nstorage.backend=inmemory\\nstorage.read-only=false\\n"); }
 }
 static long objects(JanusClient c, String id) { return ((Number)c.g().V().has("objectId",id).count().next()).longValue(); }
 static long allVertices(JanusClient c) { return ((Number)c.g().V().count().next()).longValue(); }
 static long entries(JanusClient c, String id) {
   return ((Number)c.g().V().has("lbl","OCol").has("cls",T1).outE("deepcontains").where(org.apache.tinkerpop.gremlin.process.traversal.dsl.graph.__.inV().has("objectId",id)).count().next()).longValue();
 }
 static String T1;
 public static void main(String[] args) throws Exception {
   try { run(args); System.out.println("TagObject JSP create: Fink-verified creation of ZTF/DIA/SS objects with lbl/label object and importDate, refusals write nothing, flag forwarded"); System.out.flush(); System.exit(0); }
   catch (Throwable t) { t.printStackTrace(); System.exit(1); }
 }
 static void run(String[] args) throws Exception {
   File dir=new File(args[0]);
   T1=args[1].split(",")[0];
   bundledDir=new File(dir,"bundle"); bundledDir.mkdirs();
   config(bundledDir,"CCRW"); config(bundledDir,"IJCLabRW");
   System.setProperty("fink.tag.site","TEST"); System.setProperty("fink.tag.owner.LSST","TEST"); System.setProperty("fink.tag.owner.ZTF","TEST");
   Fake finkApi=new Fake("/api/v1/objects","/api/v1/resolver"); finkApi.handler=TagCreateJspTest::fink;
   System.setProperty("fink.tag.api.LSST",finkApi.url()); System.setProperty("fink.tag.api.ZTF",finkApi.url());
   String dia="313761043604045880", ss="21163637480633927", ztf="ZTF21aaxtctv", unknown="313761043604045881";
   DIA_KNOWN.add(dia); SS_KNOWN.add(ss); ZTF_KNOWN.add(ztf);
   // 1. Without the flag (Tag on an object vertex) a missing object is refused and Fink is not asked.
   check(tag(dia,null)==404 && lastBody.contains("Object is not in the LSST graph"),"no create: 404");
   check(finkApi.requests.isEmpty(),"no Fink request without create");
   JanusClient lsst=CLIENTS.get("LSST");
   check(allVertices(lsst)==0,"nothing written");
   // 2. A DIA object known to Fink is added exactly like registerOCol adds objects, then tagged.
   check(tag(dia,true)==200,"create DIA");
   JSONObject ok=new JSONObject(lastBody);
   check(ok.getBoolean("ok") && ok.getBoolean("objectCreated") && "DIA".equals(ok.getString("finkKind")) && ok.getLong("entries")==1 &&
         ok.getString("objectId").equals(dia) && ok.getString("survey").equals("LSST"),"response "+ok);
   check(objects(lsst,dia)==1,"one object vertex");
   Map<Object,Object> v=lsst.g().V().has("objectId",dia).valueMap(true).next();
   check("object".equals(String.valueOf(v.get(org.apache.tinkerpop.gremlin.structure.T.label))),"label object: "+v);
   check(String.valueOf(v.get("lbl")).equals("[object]") && String.valueOf(v.get("objectId")).equals("["+dia+"]"),"lbl/objectId: "+v);
   check(((List)v.get("objectId")).get(0) instanceof String,"objectId stored as a string like other objects");
   check(String.valueOf(v.get("importDate")).matches("\\\\[[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2}\\\\.[0-9]{3}\\\\]"),"importDate: "+v);
   check(entries(lsst,dia)==1,"tagged once");
   check(finkApi.requests.size()==1 && finkApi.requests.get(0)[0].equals("/api/v1/objects") && finkApi.requests.get(0)[2].equals("POST"),"one DIA lookup");
   // 3. Now it is in the graph: tagged again without asking Fink, no second vertex.
   int asked=finkApi.requests.size();
   check(tag(dia,true)==200 && !new JSONObject(lastBody).getBoolean("objectCreated") && new JSONObject(lastBody).isNull("finkKind"),"existing object");
   check(finkApi.requests.size()==asked && objects(lsst,dia)==1 && entries(lsst,dia)==2,"no Fink call, no duplicate, second entry");
   // 4. A Solar System object is confirmed by the reverse resolver after the DIA lookup.
   asked=finkApi.requests.size();
   check(tag(ss,true)==200 && "SS".equals(new JSONObject(lastBody).getString("finkKind")) && objects(lsst,ss)==1 && entries(lsst,ss)==1,"create SS");
   check(finkApi.requests.size()==asked+2 && finkApi.requests.get(asked)[0].equals("/api/v1/objects") && finkApi.requests.get(asked+1)[0].equals("/api/v1/resolver"),"DIA then resolver");
   // 5. Unknown to Fink: 404, nothing written (no object, no OCol entry).
   long before=allVertices(lsst);
   check(tag(unknown,true)==404 && lastBody.contains("Object "+unknown+" is not known to Fink (LSST)"),"unknown to Fink");
   check(allVertices(lsst)==before && objects(lsst,unknown)==0,"nothing created for an unknown object");
   // A Fink row for another ID is not a confirmation.
   DIA_KNOWN.add(unknown); wrongId="313761043604045882";
   check(tag(unknown,true)==404 && objects(lsst,unknown)==0,"row for another ID");
   wrongId=null; DIA_KNOWN.remove(unknown);
   // 6. Fink unavailable, garbled or slow: 503, nothing written.
   finkStatus=500; check(tag(unknown,true)==503 && lastBody.contains("The Fink LSST API could not be asked whether object "+unknown+" exists"),"Fink error");
   finkStatus=200; finkBody="<html>"; check(tag(unknown,true)==503,"Fink garbled");
   finkBody=null; finkDelay=4000; System.setProperty("fink.tag.fink.timeout","1");
   long t=System.currentTimeMillis();
   check(tag(unknown,true)==503 && System.currentTimeMillis()-t<3900,"Fink slow is bounded");
   finkDelay=0; System.clearProperty("fink.tag.fink.timeout");
   System.setProperty("fink.tag.api.LSST","http://fink.evil.example:80");
   check(tag(unknown,true)==503,"a non-loopback API override is refused");
   System.setProperty("fink.tag.api.LSST",finkApi.url());
   check(allVertices(lsst)==before,"refusals wrote nothing");
   // 7. ZTF: written to the ZTF graph only.
   check(tag(ztf,true)==200 && "ZTF".equals(new JSONObject(lastBody).getString("finkKind")),"create ZTF");
   JanusClient ztfGraph=CLIENTS.get("ZTF");
   check(objects(ztfGraph,ztf)==1 && entries(ztfGraph,ztf)==1 && objects(lsst,ztf)==0,"ZTF graph only");
   check(tag("ZTF21aaaaaaa",true)==404 && lastBody.contains("not known to Fink (ZTF)") && objects(ztfGraph,"ZTF21aaaaaaa")==0,"unknown ZTF");
   // 8. Naming conventions and flag type are checked before anything else.
   asked=finkApi.requests.size();
   for (String bad : new String[]{"ZTF21AAXTCTV","ZTF21aaxtct","ZTF_21aaxtctv","0313761043604045880","12345678901234567890"})
     check(tag(bad,true)==400 && lastBody.contains("neither a ZTF nor an LSST object ID"),"convention "+bad);
   check(tag(dia,"yes")==400 && lastBody.contains("Invalid create flag"),"flag must be boolean");
   check(tag(dia,false)==200 && !new JSONObject(lastBody).getBoolean("objectCreated"),"create:false is the plain Tag");
   check(finkApi.requests.size()==asked,"no Fink call for refused or plain requests");
   // 9. A non-owner forwards the flag to the owner WAR (and omits it for the plain Tag).
   Fake owner=new Fake("/FinkBrowser/TagObject.jsp");
   owner.handler=(p,b)->new Object[]{200,new JSONObject().put("ok",true).put("objectId",b.getString("objectId")).put("tag",b.getString("tag")).put("survey","LSST").put("entries",1).put("objectCreated",true).put("finkKind","DIA").toString(),0L};
   System.setProperty("fink.tag.site","IJCLab"); System.setProperty("fink.tag.owner.LSST","CC");
   System.setProperty("fink.tag.url.CC",owner.url()+"/FinkBrowser/TagObject.jsp");
   long lsstNow=allVertices(lsst);
   check(tag(unknown,true)==200 && new JSONObject(lastBody).getBoolean("objectCreated"),"forwarded create relayed");
   check(new JSONObject(owner.requests.get(0)[1]).getBoolean("create"),"create forwarded");
   check(tag(dia,null)==200 && !new JSONObject(owner.requests.get(1)[1]).has("create"),"plain Tag forwards no flag");
   check(allVertices(lsst)==lsstNow,"the non-owner writes nothing");
   check(tag("ZTF21AAXTCTV",true)==400 && owner.requests.size()==2,"invalid IDs are not forwarded");
   owner.server.stop(0); finkApi.server.stop(0);
 }
}`;
  fs.writeFileSync(path.join(dir, 'TagCreateJspTest.java'), java);
  const res = path.join(dir, 'res/com/astrolabsoftware/FinkBrowser/Januser');
  fs.mkdirSync(res, {recursive: true});
  fs.copyFileSync(path.join(root, 'src/java/com/astrolabsoftware/FinkBrowser/Januser/TagNames.txt'), path.join(res, 'TagNames.txt'));
  const classpath = [lomikel, orgJson, path.join(janus, '*')].join(path.delimiter);
  for (const [cmd, args] of [['javac', ['-nowarn', '-cp', classpath, 'TagCreateJspTest.java']],
                             ['java', ['-Djava.io.tmpdir=' + dir, '-cp', `${dir}${path.delimiter}${path.join(dir, 'res')}${path.delimiter}${classpath}`, 'TagCreateJspTest', dir, tagNames.join(',')]]]) {
    const r = spawnSync(cmd, args, {cwd: dir, encoding: 'utf8', timeout: 180000});
    assert.equal(r.status, 0, `${cmd}: ${r.stdout}${r.stderr}`.slice(-4000));
    if (cmd === 'java') process.stdout.write(r.stdout.split('\n').filter(line => /^TagObject JSP/.test(line)).join('\n') + '\n');
  }
} finally { fs.rmSync(dir, {recursive: true, force: true}); }
