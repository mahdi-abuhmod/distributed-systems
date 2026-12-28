import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import java.time.*;
import java.nio.file.*;
import java.net.*;
import java.io.*;
import com.sun.net.httpserver.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.apache.kafka.clients.admin.*;
import org.apache.kafka.clients.consumer.*;
import org.apache.kafka.clients.producer.*;
import org.apache.kafka.common.*;
import org.apache.kafka.common.config.ConfigResource;

public class Cafe {
 static final String ORD="cafe.orders", IN="cafe.input", OUT="cafe.tickets", MIN="min.insync.replicas";
 static final List<String> TOPICS=List.of(ORD,IN,OUT);
 static final ObjectMapper json=new ObjectMapper();
 static final Duration tick=Duration.ofMillis(350);

 static Admin admin;
 static volatile Map<String,Object> snapshot=Map.of();
 static volatile String error="Connecting to Kafka", busy="", host="Kafka 4.3", result="";
 static volatile long updated;
 static final String boot=UUID.randomUUID().toString();
 static volatile Map<String,Object> operation=Map.of("boot",boot);
 static volatile Map<String,Object> evidence=Map.of();
 static volatile boolean restore;
 static final Deque<Object> log=new ConcurrentLinkedDeque<>(), records=new ConcurrentLinkedDeque<>();
 static final Map<String,Worker> workers=new ConcurrentHashMap<>();
 static final List<Object> lanes=new CopyOnWriteArrayList<>();
 static Map<String,Object> base(){return new HashMap<>(Map.of("bootstrap.servers","b1:9092,b2:9092,b3:9092","request.timeout.ms",4500,"default.api.timeout.ms",8000));}
 static String why(Throwable e){while(e.getCause()!=null)e=e.getCause();return e.toString();}
 static void add(Deque<Object> list,Object event){list.addFirst(event);while(list.size()>80)list.pollLast();}
 static void note(String s){add(log,Map.of("time",System.currentTimeMillis(),"text",s));System.out.println(s);}
 static <T>T get(KafkaFuture<T> f)throws Exception{return f.get(7,TimeUnit.SECONDS);}
 static List<Integer> ids(List<Node> ns){return ns==null?List.of():ns.stream().map(Node::id).toList();}
 static List<TopicPartition> parts(String t){return List.of(new TopicPartition(t,0),new TopicPartition(t,1),new TopicPartition(t,2));}
 static final ConfigResource cfg=new ConfigResource(ConfigResource.Type.TOPIC,ORD);
 static void minimum(int n)throws Exception{
  get(admin.incrementalAlterConfigs(Map.of(cfg,List.of(new AlterConfigOp(new ConfigEntry(MIN,""+n),AlterConfigOp.OpType.SET)))).all());
  note("Orders minimum ISR set to "+n);
 }
 static void create()throws Exception{
  var have=get(admin.listTopics().names());
  for(var t:TOPICS)if(!have.contains(t)){
   var topic=new NewTopic(t,Map.of(0,List.of(1,2,3),1,List.of(2,3,1),2,List.of(3,1,2))).configs(Map.of(MIN,"2"));
   get(admin.createTopics(List.of(topic)).all());note("Created "+t);
  }
 }
 static void monitor(){
  boolean started=false;String previous="";
  while(true){
   try{
    var nodes=get(admin.describeCluster().nodes()).stream().map(Node::id).sorted().toList();
    if(restore&&nodes.size()==3){minimum(2);restore=false;}
    if(!started&&nodes.size()==3){create();minimum(2);started=true;new Thread(Cafe::observe).start();}
    var ts=get(admin.describeTopics(TOPICS).allTopicNames());
    var q=get(admin.describeMetadataQuorum().quorumInfo());
    var rows=new ArrayList<Object>();
    var ends=new HashMap<TopicPartition,OffsetSpec>();for(var p:parts(ORD))ends.put(p,OffsetSpec.latest());
    var last=get(admin.listOffsets(ends).all());
    ends.replaceAll((key,value)->OffsetSpec.earliest());
    var first=get(admin.listOffsets(ends).all());
    int min=Integer.parseInt(get(admin.describeConfigs(List.of(cfg)).all()).get(cfg).get(MIN).value());
    boolean ready=started&&q.leaderId()>=0&&nodes.size()==3;
    for(var t:TOPICS)for(var p:ts.get(t).partitions()){
     int leader=p.leader()==null?-1:p.leader().id();
     ready&=leader>=0&&p.isr().size()==3;
     if(t.equals(ORD))rows.add(Map.of("p",p.partition(),"leader",leader,"replicas",ids(p.replicas()),"isr",ids(p.isr()),"elr",ids(p.elr()),"start",first.get(new TopicPartition(t,p.partition())).offset(),"end",last.get(new TopicPartition(t,p.partition())).offset()));
    }
    var groups=new ArrayList<Object>();
    for(var g:List.of("kitchen","analytics")){
     var saved=get(admin.listConsumerGroupOffsets(g).partitionsToOffsetAndMetadata());
     List<Object> offsets=new ArrayList<>();
     for(var p:parts(ORD)){
      long off=saved.containsKey(p)?saved.get(p).offset():-1;
      offsets.add(Map.of("p",p.partition(),"commit",off,"lag",Math.max(0,last.get(p).offset()-(off<0?first.get(p).offset():off))));
     }
     groups.add(Map.of("name",g,"offsets",offsets,"workers",workers.values().stream().filter(w->w.group.equals(g)).map(w->Map.of("id",w.id,"assignment",w.assignment,"processed",Map.copyOf(w.processed))).toList()));
    }
    if(!Objects.equals(snapshot.get("controller"),q.leaderId()))note("KRaft controller B"+q.leaderId());
    String layout=ts.get(ORD).partitions().stream().map(p->"P"+p.partition()+" → B"+(p.leader()==null?"?":p.leader().id())+" ISR "+ids(p.isr())).toList().toString();if(!layout.equals(previous)){note(layout);previous=layout;}
    snapshot=Map.of("ready",ready,"nodes",nodes,"rows",rows,"controller",q.leaderId(),"min",min,"groups",groups,"topics",ts.keySet());
    if(ready&&host.equals("Recovery requested"))host="Kafka 4.3";
    updated=System.currentTimeMillis();error="";
   }catch(Exception e){error=why(e);}
   try{Thread.sleep(1200);}catch(Exception e){return;}
  }
 }
 static KafkaConsumer<String,String> consumer(String g){
  var c=base();String d="org.apache.kafka.common.serialization.StringDeserializer";
  c.putAll(Map.of("group.id",g,"key.deserializer",d,"value.deserializer",d,"auto.offset.reset","earliest","enable.auto.commit",false,"isolation.level","read_committed","session.timeout.ms",10000,"heartbeat.interval.ms",2000));
  return new KafkaConsumer<>(c);
 }
 static void observe(){
  while(true)try(var c=consumer("viewer")){
   c.assign(parts(ORD));var ends=c.endOffsets(parts(ORD));
   for(var p:parts(ORD))c.seek(p,Math.max(0,ends.get(p)-20));
   while(true)for(var r:c.poll(tick))add(records,Map.of("key",r.key()==null?"∅":r.key(),"value",r.value(),"partition",r.partition(),"offset",r.offset(),"time",r.timestamp()));
  }catch(Exception e){note("Reader: "+why(e));try{Thread.sleep(2500);}catch(Exception ignored){}}
 }
 static class Worker extends Thread{
  final String id,group;volatile boolean running=true;volatile String assignment="Joining";
  final Map<String,Long> processed=new ConcurrentHashMap<>();
  Worker(String g,String i){group=g;id=i;}
  public void run(){
   try(var c=consumer(group)){
    c.subscribe(List.of(ORD),new ConsumerRebalanceListener(){
     public void onPartitionsRevoked(Collection<TopicPartition> ps){assignment="Joining";}
     public void onPartitionsAssigned(Collection<TopicPartition> ps){assignment=ps.isEmpty()?"Idle":"Joining";}
    });
    while(running){
     var rs=c.poll(tick);
     var ps=c.assignment().stream().map(p->"P"+p.partition()).sorted().toList();
     var now=ps.isEmpty()?(assignment.equals("Idle")?"Idle":"Joining"):String.join(" ",ps);
     if(!now.equals(assignment)){assignment=now;note(id+" → "+now);}
     if(!rs.isEmpty()){c.commitSync();for(var record:rs)processed.put("P"+record.partition(),record.offset());note(id+" processed and committed "+rs.count()+" orders");}
    }
   }catch(Exception e){note(id+" "+why(e));}finally{workers.remove(id,this);}
  }
 }
 static void worker(String group,boolean add){
  var names=workers.keySet().stream().filter(k->k.startsWith(group)).sorted().toList();
  if(add){
   for(int i=1;i<=4;i++){var w=new Worker(group,group+i);if(workers.putIfAbsent(w.id,w)==null){w.start();return;}}
   throw new IllegalStateException("Four workers already active");
  }else if(!names.isEmpty())workers.get(names.get(0)).running=false;
 }
 static KafkaProducer<String,String> producer(String ack,String tx){
  var p=base();p.remove("default.api.timeout.ms");
  String s="org.apache.kafka.common.serialization.StringSerializer";
  p.putAll(Map.of("acks",ack,"key.serializer",s,"value.serializer",s,"enable.idempotence",ack.equals("all"),"max.block.ms",12000,"delivery.timeout.ms",10000,"linger.ms",5));
  if("probe".equals(tx)){p.put("enable.idempotence",false);p.put("retries",0);}else if(tx!=null)p.put("transactional.id",tx);
  return new KafkaProducer<>(p);
 }
 static void publish(String id,String val,String ack,boolean keyed,boolean samples)throws Exception{
  if(!Set.of("all","1","0").contains(ack)||!id.matches("[A-Za-z0-9_-]{1,24}")||!List.of("Placed","Paid","Preparing","Ready").contains(val))throw new IllegalArgumentException("Invalid order");
  try(var p=producer(ack,null)){
   for(var k:samples?List.of("102","110","101"):List.of(id))
    for(var v:samples?List.of("Placed","Paid","Preparing","Ready"):List.of(val)){
     String body="Order "+k+" · "+v;
     var r=p.send(new ProducerRecord<>(ORD,keyed?k:null,body)).get(15,TimeUnit.SECONDS);
     evidence=Map.of("partition",r.partition(),"offset",r.hasOffset()?r.offset():-1L,"id",k,"value",v,"ack",ack,"keyed",keyed);
     note(body+" → P"+r.partition()+" · "+(ack.equals("0")?"dispatched without ACK":"acks="+ack+" offset "+r.offset()));
    }
  }
 }
 static ConsumerRecord<String,String> readOne(KafkaConsumer<String,String> c,TopicPartition tp,long offset){
  c.assign(List.of(tp));c.seek(tp,offset);
  for(int j=0;j<24;j++)for(var r:c.poll(tick))if(r.offset()==offset)return r;
  throw new IllegalStateException("Input not visible");
 }
 static void semantics(boolean crash)throws Exception{
  lanes.clear();
  String run=Long.toString(System.currentTimeMillis());
  try(var p=producer("all",null);var tx=producer("all","cafe-atomic");var reader=consumer("audit")){
   tx.initTransactions();
   var m=p.send(new ProducerRecord<>(IN,"102","Order 102 · Paid")).get();
   var tp=new TopicPartition(IN,m.partition());var dest=new TopicPartition(OUT,m.partition());
   reader.assign(List.of(dest));long begin=reader.endOffsets(List.of(dest)).get(dest);
   var next=Map.of(tp,new OffsetAndMetadata(m.offset()+1));
   for(String mode:List.of("Early commit","Late commit","Transaction")){
    String g="lab-"+mode.split(" ")[0],tag=run+" "+mode;
    var ticket=new ProducerRecord<String,String>(OUT,dest.partition(),"102","Order 102 · Preparing · "+tag);
    try(var c=consumer(g)){
     readOne(c,tp,m.offset());c.commitSync(Map.of(tp,new OffsetAndMetadata(m.offset())));
     if(mode.startsWith("Early")){c.commitSync(next);if(!crash)p.send(ticket).get();}
     else if(mode.startsWith("Late")){p.send(ticket).get();if(!crash)c.commitSync(next);}
     else{
      tx.beginTransaction();tx.send(ticket).get();tx.sendOffsetsToTransaction(next,c.groupMetadata());
      if(crash)tx.abortTransaction();else tx.commitTransaction();
     }
    }
    try(var c=consumer(g)){
     long resume=c.committed(Set.of(tp)).get(tp).offset();
     boolean retry=resume==m.offset();
     if(retry){
      readOne(c,tp,resume);
      if(mode.equals("Transaction")){
       tx.beginTransaction();tx.send(ticket).get();tx.sendOffsetsToTransaction(next,c.groupMetadata());tx.commitTransaction();
      }else{p.send(ticket).get();c.commitSync(next);}
     }
     long end=p.send(new ProducerRecord<String,String>(OUT,dest.partition(),"audit","Audit boundary "+run)).get().offset()+1;
     reader.seek(dest,begin);int count=0;
     for(int i=0;i<30&&reader.position(dest)<end;i++)for(var r:reader.poll(tick))if(r.value().endsWith(tag))count++;
     if(reader.position(dest)<end)throw new IOException("Audit incomplete");
     lanes.add(Map.of("mode",mode,"resume",resume,"input",m.offset(),"retry",retry,"count",count,"commit",c.committed(Set.of(tp)).get(tp).offset()));
     note(mode+" · read_committed tickets "+count+" · retry "+retry);
    }
   }
  }
 }
 static void replay()throws Exception{
  try(var c=consumer("replay")){
   var ps=parts(ORD);c.assign(ps);var starts=c.beginningOffsets(ps);var ends=c.endOffsets(ps);int n=0;
   var samples=new ArrayList<Object>();
   var offsets=new TreeMap<String,Long>();
   for(var t:ps){c.seek(t,starts.get(t));offsets.put("P"+t.partition(),starts.get(t));}
   for(int i=0;i<100;i++){
    if(ps.stream().allMatch(t->c.position(t)>=ends.get(t))){evidence=Map.of("count",n,"samples",samples,"starts",offsets);note("Replayed "+n+" retained orders. Group commits untouched.");return;}
    for(var r:c.poll(tick)){
     if(r.offset()>=ends.get(new TopicPartition(ORD,r.partition())))continue;
     if(++n<=12){
      samples.add(Map.of("p",r.partition(),"offset",r.offset(),"value",r.value()));
      note("Replay P"+r.partition()+" @"+r.offset()+" "+r.value());
     }
    }
   }throw new IOException("Replay incomplete");
  }
 }
 static void signal(List<Integer> nodes,String operation)throws Exception{
  String id=UUID.randomUUID().toString();
  for(int n:nodes){
   var tmp=Path.of("signals/b"+n+".tmp");
   Files.writeString(tmp,id+" "+operation+"\n");
   Files.move(tmp,Path.of("signals/b"+n+".cmd"),StandardCopyOption.ATOMIC_MOVE);
  }
  for(int i=0;i<150;i++){
   int done=0;
   for(int n:nodes){
    var f=Path.of("signals/b"+n+".done");
    if(Files.exists(f)&&Files.readString(f).trim().equals(id))done++;
   }
   if(done==nodes.size())return;
   Thread.sleep(250);
  }
  throw new IOException("Broker supervisor unavailable. Start all four containers in Docker Desktop.");
 }
 static synchronized void submit(Map<String,String> x){
  if(!busy.isEmpty())throw new IllegalStateException("Another operation is pending");
  String a=x.get("action");busy=a;result="";evidence=Map.of();
  new Thread(()->{
   try{
    switch(a){
     case "send","sample"->publish(x.get("id"),x.get("value"),x.get("ack"),"true".equals(x.get("keyed")),a.equals("sample"));
     case "probe"->{try(var p=producer("all","probe")){var r=p.send(new ProducerRecord<>(ORD,"102","Order 102 · Ready")).get();note("Probe accepted at "+r.offset());}}
     case "min"->{int n=Integer.parseInt(x.get("min"));if(n<1||n>3)throw new IllegalArgumentException();minimum(n);}
     case "create"->{create();note("Verified "+TOPICS);}
     case "replay"->replay();
     case "normal","crash"->semantics(a.equals("crash"));
     case "join","leave"->{var g=x.get("group");if(!Set.of("kitchen","analytics").contains(g))throw new IllegalArgumentException();worker(g,a.equals("join"));}
     case "fail1","fail2","fail3","stop","up","reset","quorum"->{
      if(Set.of("reset","quorum","stop").contains(a)&&!a.equals(x.get("confirm")))throw new IllegalArgumentException("Confirmation required");

      if(a.startsWith("fail")&&(!Boolean.TRUE.equals(snapshot.get("ready"))||!error.isEmpty()))throw new IOException("Recover all replicas before another failure");
      if(Set.of("stop","reset","quorum").contains(a))workers.values().forEach(w->w.running=false);
      note("Requested "+a);
      var all=List.of(1,2,3);
      switch(a){
       case "up"->{signal(all,"start");restore=true;host="Recovery requested";}
       case "stop"->{signal(all,"stop");host="Brokers stopped";}
       case "reset"->{signal(all,"stop");signal(all,"clear");signal(all,"start");System.exit(0);}
       case "quorum"->{signal(List.of(1,2),"fail");host="B1 and B2 stopped";}
       default->{int id=Integer.parseInt(a.substring(4));
        if("0".equals(x.get("partition"))){
         var partition=get(admin.describeTopics(List.of(ORD)).allTopicNames()).get(ORD).partitions().stream().filter(r->r.partition()==0).findFirst().orElseThrow();
         if(partition.leader()==null||partition.leader().id()!=id||partition.isr().size()!=3)
          throw new IOException("P0 leadership or ISR changed. Refresh and retry.");
        }
        signal(List.of(id),"fail");host="Stopped B"+id;}
      }
     }
     default->throw new IllegalArgumentException("Unknown action");
    }
    result="Completed "+a;
   }catch(Throwable e){result="Error · "+why(e);note(result);}finally{
    operation=Map.of("boot",boot,"id",x.getOrDefault("requestId",""),"action",a,"outcome",result,"data",evidence);
    busy="";
   }
  }).start();
 }
 static void respond(HttpExchange e,int status,String type,byte[] data)throws IOException{
  var h=e.getResponseHeaders();h.set("Content-Type",type+"; charset=utf-8");h.set("Cache-Control","no-store");h.set("Content-Security-Policy","default-src 'self'; frame-ancestors 'none'; object-src 'none'");
  e.sendResponseHeaders(status,data.length);e.getResponseBody().write(data);e.close();
 }
 static void api(HttpExchange e)throws IOException{
  try{
   String path=e.getRequestURI().getPath(),h=e.getRequestHeaders().getFirst("Host"),o=e.getRequestHeaders().getFirst("Origin");
   if(!h.matches("(127\\.0\\.0\\.1|localhost):[0-9]+")||o!=null&&!o.equals("http://"+h))throw new IOException("Local access only");
   String reply="OK";
   switch(path){
    case "/","/app.js","/style.css"->{respond(e,200,path.equals("/")?"text/html":path.endsWith("js")?"text/javascript":"text/css",Files.readAllBytes(Path.of("web"+(path.equals("/")?"/index.html":path))));return;}
    case "/ready"->reply=Boolean.TRUE.equals(snapshot.get("ready"))&&error.isEmpty()&&System.currentTimeMillis()-updated<7500?"CAFE43_READY":"CAFE43_WAIT";
    case "/state"->reply=json.writeValueAsString(Map.of("cluster",snapshot,"error",error,"updated",updated,"busy",busy,"host",host,"result",result,"events",records.toArray(),"log",log.toArray(),"lanes",lanes.toArray(),"operation",operation));
    case "/action"->{
     if(!"POST".equals(e.getRequestMethod())||!"1".equals(e.getRequestHeaders().getFirst("X-Cafe")))throw new IOException("Invalid request");
     submit(json.readValue(e.getRequestBody().readNBytes(2048),new com.fasterxml.jackson.core.type.TypeReference<Map<String,String>>(){}));
    }
    default->throw new IOException("Unknown route");
   }
   respond(e,200,"text/plain",reply.getBytes());
  }catch(Exception ex){respond(e,400,"text/plain",why(ex).getBytes());}
 }
 public static void main(String[] args)throws Exception{
  admin=Admin.create(base());var server=HttpServer.create(new InetSocketAddress(8787),32);
  server.createContext("/",Cafe::api);server.setExecutor(Executors.newFixedThreadPool(6));server.start();new Thread(Cafe::monitor).start();
 }
}
