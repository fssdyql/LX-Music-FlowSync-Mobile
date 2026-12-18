package cn.toside.music.mobile.crypto;

import android.app.Activity;
import android.content.Intent;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import com.facebook.react.bridge.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.crypto.*;
import javax.crypto.spec.*;

/** Document picker for portable archives. No filesystem path or persisted URI grant is required. */
public final class FsDocuments extends ReactContextBaseJavaModule {
  private static final int PICK = 0x4653;
  private static final int LIMIT = 96 * 1024 * 1024;
  private static final byte[] HEADER = { 'F','S','M','B',1 };
  private final ExecutorService worker = Executors.newSingleThreadExecutor();
  private volatile Request pending;
  private static final class Request {
    final Promise promise;
    final String payload, password;
    final boolean encrypted;
    Request(Promise p, String s, String pass, boolean enc) { promise=p; payload=s; password=pass; encrypted=enc; }
  }
  public FsDocuments(ReactApplicationContext ctx) {
    super(ctx);
    ctx.addActivityEventListener(new BaseActivityEventListener() {
      @Override public void onActivityResult(Activity activity,int requestCode,int resultCode,Intent data) {
        if (requestCode == PICK_TREE) { pickedDirectory(resultCode,data); return; }
        if (requestCode != PICK) return;
        final Request req;
        synchronized (FsDocuments.this) { req=pending; pending=null; }
        if (req == null) return;
        final Uri uri=data==null ? null : data.getData();
        if (resultCode!=Activity.RESULT_OK || uri==null) { req.promise.resolve(null); return; }
        if (!"content".equals(uri.getScheme())) { req.promise.reject("E_DOCUMENT","content URI required"); return; }
        worker.execute(() -> process(req, uri));
      }
    });
  }
  @Override public String getName() { return "FsDocuments"; }
  @ReactMethod public synchronized void select(String name, String payload, String password, boolean encrypted, Promise promise) {
    Activity a = getCurrentActivity();
    if (pending!=null || treeRequest!=null || a==null) { promise.reject("E_BUSY","Picker unavailable"); return; }
    if (encrypted && (password==null || password.length()<8)) { promise.reject("E_PASS","Password required"); return; }
    Intent pick = new Intent(payload==null ? Intent.ACTION_OPEN_DOCUMENT : Intent.ACTION_CREATE_DOCUMENT);
    pick.addCategory(Intent.CATEGORY_OPENABLE);
    pick.setType(payload==null ? "*/*" : encrypted ? "application/octet-stream" : "application/json");
    if (payload!=null) pick.putExtra(Intent.EXTRA_TITLE,name);
    pending=new Request(promise,payload,password,encrypted);
    try { a.startActivityForResult(pick,PICK); }
    catch (Exception e) { pending=null; promise.reject("E_PICK","Document picker unavailable"); }
  }
  private static byte[] crypt(byte[] input, String password, boolean write) throws Exception {
    final int prefix=HEADER.length+16+12;
    byte[] salt=new byte[16], nonce=new byte[12];
    if (write) { SecureRandom random=new SecureRandom(); random.nextBytes(salt); random.nextBytes(nonce); }
    else {
      if (input.length<prefix+16 || !Arrays.equals(HEADER,Arrays.copyOf(input,HEADER.length))) throw new IOException();
      System.arraycopy(input,HEADER.length,salt,0,16); System.arraycopy(input,HEADER.length+16,nonce,0,12);
    }
    PBEKeySpec spec=new PBEKeySpec(password.toCharArray(),salt,600000,256);
    byte[] raw;
    try { raw=SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded(); }
    finally { spec.clearPassword(); }
    Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
    try { cipher.init(write?Cipher.ENCRYPT_MODE:Cipher.DECRYPT_MODE,new SecretKeySpec(raw,"AES"),new GCMParameterSpec(128,nonce)); }
    finally { Arrays.fill(raw,(byte)0); }
    cipher.updateAAD(HEADER);
    if (!write) return cipher.doFinal(input,prefix,input.length-prefix);
    byte[] bytes=new byte[prefix+cipher.getOutputSize(input.length)];
    System.arraycopy(HEADER,0,bytes,0,HEADER.length); System.arraycopy(salt,0,bytes,HEADER.length,16); System.arraycopy(nonce,0,bytes,HEADER.length+16,12);
    cipher.doFinal(input,0,input.length,bytes,prefix);
    return bytes;
  }
  private void process(Request req, Uri uri) {
    ContentResolver cr=getReactApplicationContext().getContentResolver();
    try {
      if (req.payload!=null) {
        byte[] plain=req.payload.getBytes(StandardCharsets.UTF_8);
        if (plain.length>LIMIT-128) throw new IOException();
        byte[] bytes=req.encrypted?crypt(plain,req.password,true):plain;
        try(OutputStream out=cr.openOutputStream(uri,"wt")) { if(out==null)throw new IOException(); out.write(bytes); }
        req.promise.resolve(true);
      } else {
        ByteArrayOutputStream data=new ByteArrayOutputStream();
        try(InputStream in=cr.openInputStream(uri)) {
          if(in==null)throw new IOException(); byte[] buf=new byte[32768]; int count;
          while ((count=in.read(buf))!=-1) { if(data.size()+count>LIMIT)throw new IOException(); data.write(buf,0,count); }
        }
        byte[] bytes=data.toByteArray();
        req.promise.resolve(new String(req.encrypted ? crypt(bytes,req.password,false) : bytes,StandardCharsets.UTF_8));
      }
    } catch(Exception e) { req.promise.reject("E_DOCUMENT","Cannot read or write archive"); }
  }

  private static final String DIR = "FS Music";
  private static String detectAudio(File file) throws IOException {
    byte[] b=new byte[16]; int size;
    try(InputStream stream=new FileInputStream(file)) { size=stream.read(b); }
    if(size<12) throw new IOException();
    String head=new String(b,StandardCharsets.ISO_8859_1);
    if(head.startsWith("fLaC")) return "flac";
    if(head.startsWith("OggS")) return "ogg";
    if(head.startsWith("RIFF") && head.startsWith("WAVE",8)) return "wav";
    if(head.startsWith("MAC ")) return "ape";
    if(head.startsWith("ftyp",4)) return "m4a";
    if((b[0]&255)==255 && (b[1]&246)==240) return "aac";
    if(head.startsWith("ID3") || ((b[0]&255)==255 && (b[1]&224)==224)) return "mp3";
    throw new IOException();
  }
  private File cacheFile(String file) throws IOException {
    File src=new File(file).getCanonicalFile();
    File root=getReactApplicationContext().getCacheDir().getCanonicalFile();
    if (!root.equals(src.getParentFile()) || !src.getName().matches("fsdl-[0-9a-z-]+\\.[a-z0-9]+") || !src.isFile()) throw new IOException();
    return src;
  }
  @ReactMethod public void identify(String file, Promise promise) {
    worker.execute(() -> {
      try {
        File src=cacheFile(file);
        String ext=detectAudio(src);
        File dst=new File(src.getParentFile(),src.getName().replaceFirst("\\.part$","."+ext));
        if(dst.exists() || !src.renameTo(dst)) throw new IOException();
        promise.resolve(dst.getAbsolutePath());
      } catch(Exception e){ promise.reject("E_AUDIO", "Invalid audio"); }
    });
  }
  private String mime(String ext) {
    switch(ext) {
      case "flac": return "audio/flac";
      case "wav": return "audio/wav";
      case "ogg": return "audio/ogg";
      case "m4a": return "audio/mp4";
      case "ape": return "audio/x-ape";
      case "aac": return "audio/aac";
      default: return "audio/mpeg";
    }
  }
  private static void stream(File audio, String text, OutputStream dest) throws IOException {
    if(dest==null) throw new IOException();
    if(text!=null) { dest.write(text.getBytes(StandardCharsets.UTF_8)); return; }
    try(InputStream in=new BufferedInputStream(new FileInputStream(audio))) {
      int n; byte[] buf=new byte[65536];
      while((n=in.read(buf))!=-1) dest.write(buf,0,n);
    }
  }
  private static final class Saved {
    final String path;
    final Uri uri;
    Saved(String path, Uri uri) { this.path=path; this.uri=uri; }
  }
  private static void verify(ContentResolver resolver, Uri uri, long expected) throws IOException {
    try (android.content.res.AssetFileDescriptor fd=resolver.openAssetFileDescriptor(uri,"r")) {
      if (fd==null || (fd.getLength()>=0 && fd.getLength()!=expected)) throw new IOException("Incorrect length");
    }
    try (InputStream input=resolver.openInputStream(uri)) {
      if(input==null || input.read()<0) throw new IOException("Empty file");
    }
  }
  @android.annotation.TargetApi(29)
  private Saved insert(File audio, String text, String name, String type, boolean fallback) throws IOException {
    ContentResolver resolver=getReactApplicationContext().getContentResolver();
    Uri collection=text==null ? MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY) :
      fallback ? MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY) : MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
    ContentValues values=new ContentValues();
    String folder=(fallback ? Environment.DIRECTORY_DOWNLOADS : Environment.DIRECTORY_MUSIC)+"/"+DIR+"/";
    values.put(MediaStore.MediaColumns.RELATIVE_PATH,folder);
    values.put(MediaStore.MediaColumns.DISPLAY_NAME,name);
    // text/plain lets MediaProvider silently append .txt to a .lrc filename.
    values.put(MediaStore.MediaColumns.MIME_TYPE,text==null ? type : "application/x-lrc");
    values.put(MediaStore.MediaColumns.IS_PENDING,1);
    Uri target=resolver.insert(collection,values);
    if(target==null) throw new IOException("Provider refused file");
    boolean saved=false;
    try {
      try(OutputStream dest=resolver.openOutputStream(target,"w")) { stream(audio,text,dest); }
      values.clear(); values.put(MediaStore.MediaColumns.IS_PENDING,0);
      if(resolver.update(target,values,null,null)!=1) throw new IOException("Cannot publish");
      try(android.database.Cursor cursor=resolver.query(target,new String[]{MediaStore.MediaColumns.DISPLAY_NAME,MediaStore.MediaColumns.RELATIVE_PATH},null,null,null)) {
        if(cursor==null || !cursor.moveToFirst()) throw new IOException("Missing entry");
        String actual=cursor.getString(0);
        if(actual==null || (text!=null && !actual.endsWith(".lrc"))) throw new IOException("Invalid filename");
        name=actual;
        folder=cursor.getString(1);
      }
      verify(resolver,target,text==null ? audio.length() : text.getBytes(StandardCharsets.UTF_8).length);
      saved=true;
      return new Saved(folder+name,target);
    } finally { if(!saved) resolver.delete(target,null,null); }
  }
  @SuppressWarnings("deprecation")
  private Saved legacy(File src,String text,String name,String type) throws IOException {
    File dir=new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MUSIC),DIR);
    if(!dir.isDirectory() && !dir.mkdirs()) throw new IOException();
    File out=new File(dir,name);
    String base=name.substring(0,name.lastIndexOf('.')),ext=name.substring(name.lastIndexOf('.'));
    for(int i=1;!out.createNewFile();i++) { if(i>10000) throw new IOException(); out=new File(dir,base+" ("+i+")"+ext); }
    try {
      try(OutputStream dest=new BufferedOutputStream(new FileOutputStream(out))) { stream(src,text,dest); }
      verify(getReactApplicationContext().getContentResolver(),Uri.fromFile(out),text==null ? src.length() : text.getBytes(StandardCharsets.UTF_8).length);
    } catch(IOException e){ out.delete(); throw e; }
    android.media.MediaScannerConnection.scanFile(getReactApplicationContext(),new String[]{out.getAbsolutePath()},new String[]{type},null);
    return new Saved("Music/"+DIR+"/"+out.getName(),Uri.fromFile(out));
  }
  // STREAMINFO describes the encoded audio, even when the platform decoder outputs 16-bit PCM.
  private static void readFlacStreamInfo(File file, WritableMap map) {
    try (java.io.DataInputStream input = new java.io.DataInputStream(new java.io.FileInputStream(file))) {
      if (input.readInt() != 0x664c6143 || (input.readInt() & 0x7fffffff) != 34) return;
      byte[] streamInfo = new byte[34];
      input.readFully(streamInfo);
      int rate = ((streamInfo[10] & 255) << 12) | ((streamInfo[11] & 255) << 4) | ((streamInfo[12] & 255) >>> 4);
      int depth = 1 + ((streamInfo[12] & 1) << 4) + ((streamInfo[13] & 255) >>> 4);
      if (rate > 0 && depth >= 4) {
        map.putInt("sampleRate", rate);
        map.putInt("bits", depth);
      }
    } catch (IOException ignored) {}
  }

  @ReactMethod public void audioStats(String path,Promise p) {
    worker.execute(() -> {
      try {
        File file=cacheFile(path);
        WritableMap map=Arguments.createMap();
        map.putDouble("bytes",file.length());
        map.putString("format",detectAudio(file));
        android.media.MediaMetadataRetriever reader=new android.media.MediaMetadataRetriever();
        try {
          reader.setDataSource(file.getAbsolutePath());
          String br=reader.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_BITRATE);
          if(br!=null)map.putInt("bitrate",Math.round(Float.parseFloat(br)/1000f));
          if(Build.VERSION.SDK_INT>=31){
            String hz=reader.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_SAMPLERATE);
            if(hz!=null)map.putInt("sampleRate",Integer.parseInt(hz));
            String bits=reader.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_BITS_PER_SAMPLE);
            if(bits!=null)map.putInt("bits",Integer.parseInt(bits));
          }
        } catch(Exception ignored) {} finally { try {reader.release();} catch(Exception ignored){} }
        readFlacStreamInfo(file, map);
        p.resolve(map);
      }catch(Exception e){p.reject("E_AUDIO","Could not read audio");}
    });
  }
  private static final int PICK_TREE = 0x4654;
  private Promise treeRequest;
  @ReactMethod public synchronized void chooseDownloadTree(String previous, Promise p) {
    Activity a=getCurrentActivity();
    if(a==null || pending!=null || treeRequest!=null){p.reject("E_BUSY","Picker unavailable");return;}
    Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
    i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION |
      Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
    if(Build.VERSION.SDK_INT>=26 && previous!=null && !previous.isEmpty()) {
      try { i.putExtra(android.provider.DocumentsContract.EXTRA_INITIAL_URI,treeRoot(Uri.parse(previous))); } catch(Exception ignored) {}
    }
    treeRequest=p;
    try { a.startActivityForResult(i,PICK_TREE); }
    catch(Exception error){treeRequest=null;p.reject("E_PICK","Directory chooser unavailable");}
  }
  private static Uri treeRoot(Uri tree) {
    return android.provider.DocumentsContract.buildDocumentUriUsingTree(tree,android.provider.DocumentsContract.getTreeDocumentId(tree));
  }
  private static String displayName(ContentResolver resolver,Uri uri) throws IOException {
    try(android.database.Cursor c=resolver.query(uri,new String[]{android.provider.OpenableColumns.DISPLAY_NAME},null,null,null)) {
      if(c==null || !c.moveToFirst() || c.isNull(0)) throw new IOException("Missing document");
      return c.getString(0);
    }
  }
  private void pickedDirectory(int result, Intent data) {
    final Promise p;
    synchronized(this){p=treeRequest;treeRequest=null;}
    if(p==null)return;
    final Uri tree=data==null ? null : data.getData();
    if(result!=Activity.RESULT_OK || tree==null){p.resolve(null);return;}
    worker.execute(() -> {
      try {
        ContentResolver cr=getReactApplicationContext().getContentResolver();
        int flags=Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
        if((data.getFlags() & flags)!=flags)throw new IOException("Folder not writable");
        Uri root=treeRoot(tree);
        try(android.database.Cursor c=cr.query(root,new String[]{android.provider.DocumentsContract.Document.COLUMN_FLAGS},null,null,null)) {
          if(c==null || !c.moveToFirst() || (c.getInt(0)&android.provider.DocumentsContract.Document.FLAG_DIR_SUPPORTS_CREATE)==0) throw new IOException("Read only");
        }
        String name=displayName(cr,root);
        cr.takePersistableUriPermission(tree,flags);
        String docId=android.provider.DocumentsContract.getTreeDocumentId(tree);
        if("com.android.externalstorage.documents".equals(tree.getAuthority())) name=docId.startsWith("primary:") ? docId.substring(8) : docId;
        WritableMap out=Arguments.createMap();out.putString("uri",tree.toString());out.putString("name",name);p.resolve(out);
      }catch(Exception error){p.reject("E_TREE","Folder permission unavailable");}
    });
  }
  private Saved writeTree(Uri tree,File audio,String lyrics,String name,String type) throws IOException {
    ContentResolver cr=getReactApplicationContext().getContentResolver();
    Uri uri=android.provider.DocumentsContract.createDocument(cr,treeRoot(tree),type,name);
    if(uri==null)throw new IOException("Create failed");
    boolean success=false;
    try {
      try(OutputStream dest=cr.openOutputStream(uri,"w")){if(dest==null)throw new IOException("Open failed");stream(audio,lyrics,dest);}
      verify(cr,uri,lyrics==null ? audio.length() : lyrics.getBytes(StandardCharsets.UTF_8).length);
      String actual=displayName(cr,uri);
      if(lyrics!=null && !actual.toLowerCase(java.util.Locale.ROOT).endsWith(".lrc"))throw new IOException("Wrong lyric extension");
      success=true;
      return new Saved(displayName(cr,treeRoot(tree))+"/"+actual,uri);
    }finally{if(!success)try{android.provider.DocumentsContract.deleteDocument(cr,uri);}catch(Exception ignored){}}
  }
  @ReactMethod public void openDownloadFolder(String treeValue,String path,Promise p) {
    Activity a=getCurrentActivity();
    if(a==null){p.reject("E_VIEW","Activity unavailable");return;}
    try {
      boolean custom=treeValue!=null && !treeValue.isEmpty();
      String directory=path!=null && (path.startsWith("Download/") || path.contains("/Download/")) ? Environment.DIRECTORY_DOWNLOADS : Environment.DIRECTORY_MUSIC;
      Uri root=custom ? treeRoot(Uri.parse(treeValue)) : android.provider.DocumentsContract.buildDocumentUri("com.android.externalstorage.documents","primary:"+directory+"/"+DIR);
      Intent view=new Intent(Intent.ACTION_VIEW).setDataAndType(root,android.provider.DocumentsContract.Document.MIME_TYPE_DIR);
      if(custom)view.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
      try {a.startActivity(view);p.resolve(true);return;}catch(android.content.ActivityNotFoundException | SecurityException ignored){}
      if(Build.VERSION.SDK_INT>=26){
        Intent browse=new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE);
        browse.putExtra(android.provider.DocumentsContract.EXTRA_INITIAL_URI,root);
        a.startActivity(browse);p.resolve(true);return;
      }
      throw new IOException("No folder viewer");
    }catch(Exception ignored){p.reject("E_VIEW","Folder viewer unavailable");}
  }
  @ReactMethod public void publishAudio(String path,String title,String lyrics,String destination,Promise promise) {
    worker.execute(() -> {
      try {
        File file=cacheFile(path);
        String ext=detectAudio(file);
        String stem=title.replaceAll("[\\\\/:*?\\\"<>|\\p{Cntrl}]","_").trim();
        if(stem.isEmpty()) stem="FS Music";
        if(stem.length()>64) stem=stem.substring(0,64);
        String filename=stem+"."+ext;
        Uri tree=destination==null || destination.isEmpty() ? null : Uri.parse(destination);
        Saved audio=tree!=null ? writeTree(tree,file,null,filename,mime(ext)) : Build.VERSION.SDK_INT>=29 ? insert(file,null,filename,mime(ext),false) : legacy(file,null,filename,mime(ext));
        WritableMap result=Arguments.createMap();
        result.putString("audio",audio.path);
        result.putString("uri",audio.uri.toString());
        result.putDouble("bytes",file.length());
        if(lyrics!=null && !lyrics.isEmpty()) {
          String side=audio.path.substring(audio.path.lastIndexOf('/')+1,audio.path.lastIndexOf('.'))+".lrc";
          try {
            Saved target=tree==null ? null : writeTree(tree,null,lyrics,side,"application/x-lrc");
            if(tree==null) {
              // Prefer a real .lrc beside the audio where the storage policy permits it.
              try { target=legacy(null,lyrics,side,"application/x-lrc"); } catch(Exception ignored) {}
            }
            if(tree==null && target==null && Build.VERSION.SDK_INT>=29){
              try { target=insert(null,lyrics,side,"application/x-lrc",false); }
              catch(Exception refused) { target=insert(null,lyrics,side,"application/x-lrc",true); }
            }
            if(target!=null){result.putString("lyric",target.path);result.putString("lyricUri",target.uri.toString());}
          } catch(Exception e) { result.putNull("lyric"); }
        }
        promise.resolve(result);
      } catch(Exception e) { promise.reject(destination!=null && !destination.isEmpty() ? "E_TREE" : "E_SAVE","Cannot save audio"); }
    });
  }

  private final ExecutorService tagWorker = Executors.newSingleThreadExecutor();
  private Uri audioUri(String value) throws IOException {
    if (value.startsWith("/")) return Uri.fromFile(new File(value));
    Uri uri = Uri.parse(value);
    if (!"content".equals(uri.getScheme()) && !"file".equals(uri.getScheme())) throw new IOException("Not local audio");
    return uri;
  }
  @ReactMethod public void embeddedCover(String path, Promise result) {
    tagWorker.execute(() -> {
      android.media.MediaMetadataRetriever retriever = new android.media.MediaMetadataRetriever();
      try {
        retriever.setDataSource(getReactApplicationContext(), audioUri(path));
        byte[] bytes = retriever.getEmbeddedPicture();
        if (bytes == null || bytes.length < 16 || bytes.length > 16777216) { result.resolve(""); return; }
        android.graphics.BitmapFactory.Options bounds = new android.graphics.BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) { result.resolve(""); return; }
        File dir = new File(getReactApplicationContext().getCacheDir(), "local-media-metadata");
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("Cover cache");
        String key = new java.math.BigInteger(1, java.security.MessageDigest.getInstance("SHA-256").digest(bytes)).toString(16);
        File dest = new File(dir, key + ("image/png".equals(bounds.outMimeType) ? ".png" : ".jpg"));
        if (dest.length() != bytes.length) {
          try (FileOutputStream out = new FileOutputStream(dest)) { out.write(bytes); }
        }
        result.resolve(Uri.fromFile(dest).toString());
      } catch (Exception ignored) { result.resolve(""); }
      finally { try { retriever.release(); } catch (Exception ignored) {} }
    });
  }
  private static int syncInt(byte[] b, int i) {
    return ((b[i]&127)<<21) | ((b[i+1]&127)<<14) | ((b[i+2]&127)<<7) | (b[i+3]&127);
  }
  private static String lyricsFromTags(InputStream source) throws IOException {
    DataInputStream in = new DataInputStream(new BufferedInputStream(source));
    int magic = in.readInt();
    if ((magic >>> 8) == 0x494433) {
      int version = magic & 255;
      if (version != 3 && version != 4) return "";
      in.readUnsignedByte(); int flags = in.readUnsignedByte();
      byte[] header = new byte[10]; in.readFully(header,0,4);
      int left = Math.min(syncInt(header,0), 33554432);
      if ((flags & 64) != 0) {
        in.readFully(header,0,4);
        int extra = version == 4 ? syncInt(header,0)-4 : java.nio.ByteBuffer.wrap(header).getInt();
        if (extra < 0 || extra > left-4 || in.skipBytes(extra) != extra) return "";
        left -= extra+4;
      }
      while (left >= 10) {
        in.readFully(header); left -= 10;
        int size = version == 4 ? syncInt(header,4) : java.nio.ByteBuffer.wrap(header).getInt(4);
        if (size <= 0 || size > left) break;
        left -= size;
        String type = new String(header,0,4,StandardCharsets.US_ASCII);
        if ((!"USLT".equals(type) && !"TXXX".equals(type)) || size > 1048576 || size < 5) {
          if (in.skipBytes(size) != size) break;
          continue;
        }
        byte[] data = new byte[size]; in.readFully(data);
        int e = data[0] & 255;
        int step = e == 1 || e == 2 ? 2 : 1;
        int start = "USLT".equals(type) ? 4 : 1;
        int pos = start;
        while (pos+step <= size && (data[pos] != 0 || (step == 2 && data[pos+1] != 0))) pos += step;
        if (pos+step >= size) continue;
        java.nio.charset.Charset cs = e == 0 ? StandardCharsets.ISO_8859_1 : e == 2 ? StandardCharsets.UTF_16BE : e == 1 ? StandardCharsets.UTF_16 : StandardCharsets.UTF_8;
        if (start == 1 && !new String(data,start,pos-start,cs).toUpperCase(java.util.Locale.ROOT).contains("LYRIC")) continue;
        if (e == 1 && data[start] == (byte)255 && data[start+1] == (byte)254) cs = StandardCharsets.UTF_16LE;
        String value = new String(data,pos+step,size-pos-step,cs).replace("\u0000", "").replace("\ufeff", "").trim();
        if (!value.isEmpty()) return value;
      }
    } else if (magic == 0x664c6143) {
      for (int n=0; n<100; n++) {
        int header = in.readInt(); int size = header & 0xffffff;
        if (((header >>> 24)&127) == 4 && size <= 4194304) {
          byte[] block = new byte[size]; in.readFully(block);
          java.nio.ByteBuffer buf = java.nio.ByteBuffer.wrap(block).order(java.nio.ByteOrder.LITTLE_ENDIAN);
          int vendor=buf.getInt(); if (vendor<0 || vendor>buf.remaining()-4) return "";
          buf.position(4+vendor); int count=buf.getInt();
          for (int i=0; i<count && buf.remaining()>=4; i++) {
            int length=buf.getInt(); if(length<0 || length>buf.remaining()) break;
            String line=new String(block,buf.position(),length,StandardCharsets.UTF_8); buf.position(buf.position()+length);
            int eq=line.indexOf('='); if(eq<1) continue;
            String key=line.substring(0,eq).toUpperCase(java.util.Locale.ROOT);
            if (key.equals("LYRICS") || key.equals("UNSYNCEDLYRICS") || key.equals("LYRIC") || key.equals("SYNCEDLYRICS")) {
              String value=line.substring(eq+1).trim(); if (!value.isEmpty()) return value;
            }
          }
        } else if (in.skipBytes(size) != size) break;
        if (header < 0) break;
      }
    }
    return "";
  }
  @ReactMethod public void embeddedLyric(String path, Promise result) {
    tagWorker.execute(() -> {
      try (InputStream input = getReactApplicationContext().getContentResolver().openInputStream(audioUri(path))) {
        result.resolve(input == null ? "" : lyricsFromTags(input));
      } catch (Exception ignored) { result.resolve(""); }
    });
  }
}
