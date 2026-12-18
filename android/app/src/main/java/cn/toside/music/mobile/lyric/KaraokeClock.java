package cn.toside.music.mobile.lyric;

import java.util.ArrayList;
import java.util.TreeMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Immutable word offsets in milliseconds, measured against the lyric player's clock. */
final class KaraokeClock {
  private static final Pattern STAMP = Pattern.compile("^\\s*\\[(\\d{1,4}):(\\d{1,2})(?:[.:](\\d{1,3}))?\\]");
  private static final Pattern WORD = Pattern.compile("<(\\d{1,7}),(\\d{1,7})>");
  private final TreeMap<Integer, Row> rows = new TreeMap<>();
  static final class Row {
    String text;
    final ArrayList<Integer> starts = new ArrayList<>(), ends = new ArrayList<>(), offsets = new ArrayList<>();
    float progress(int now) {
      int previous = 0;
      for(int i=0; i<starts.size(); i++) {
        int from=starts.get(i), to=ends.get(i), count=offsets.get(i);
        if(now < from) return previous;
        if(now < to) return previous + (float)(now-from)*(count-previous)/(to-from);
        previous=count;
      }
      return previous;
    }
    int end() { return ends.get(ends.size()-1); }
  }
  KaraokeClock(String raw) {
    if (raw == null || raw.length()==0 || raw.length()>2097152) return;
    for (String line : raw.split("\\r?\\n")) {
      Matcher stamp=STAMP.matcher(line);
      if (!stamp.find()) continue;
      int ms=(Integer.parseInt(stamp.group(1))*60+Integer.parseInt(stamp.group(2)))*1000;
      String fraction=stamp.group(3);
      if(fraction!=null) ms+=Integer.parseInt((fraction+"000").substring(0,3));
      Matcher word=WORD.matcher(line);
      if(!word.find(stamp.end())) continue;
      Row row=new Row();
      StringBuilder body=new StringBuilder();
      do {
        int start=ms+Integer.parseInt(word.group(1));
        int duration=Math.max(1,Integer.parseInt(word.group(2)));
        int pos=word.end();
        boolean more=word.find();
        int end=more ? word.start() : line.length();
        if (end>pos) {
          body.append(line,pos,end);
          row.starts.add(start); row.ends.add(start+duration); row.offsets.add(body.length());
        }
        if(!more) break;
      } while(row.starts.size()<600);
      row.text=body.toString();
      if(!row.starts.isEmpty()) rows.put(ms,row);
    }
  }
  Row find(int time,String text) {
    if (text==null || text.length()==0) return null;
    Row row=rows.get(time);
    if (row!=null && text.equals(row.text)) return row;
    for(Row candidate : rows.subMap(time-240,true,time+240,true).values())
      if (text.equals(candidate.text)) return candidate;
    return null;
  }
}
