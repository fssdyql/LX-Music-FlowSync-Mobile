package cn.toside.music.mobile.lyric;

import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.text.Layout;
import android.view.View;
import android.widget.TextView;

/** Draw the unsung part over the primary line; keep translation and romanization untouched. */
final class KaraokePaint {
  private KaraokeClock.Row row;
  private LyricPlayer clock;
  private int unplayed;
  private final Path clip = new Path();
  void bind(KaraokeClock.Row next, LyricPlayer player, int color) {
    row=next; clock=player; unplayed=color;
  }
  private float progress(View owner) {
    if(row==null || clock==null) return -1;
    int now=clock.wordPosition();
    if(now>=row.end()) return -1;
    if(clock.wordRunning()) owner.postInvalidateOnAnimation();
    return row.progress(now);
  }
  void single(Canvas canvas, TextView owner, String text, Paint paint, float x,float y) {
    float pos=progress(owner);
    if(pos<0 || !text.equals(row.text)) return;
    int i=Math.min((int)pos,text.length());
    float left=paint.measureText(text,0,i);
    if(i<text.length()) left+=(paint.measureText(text,0,i+1)-left)*(pos-i);
    int color=paint.getColor(); int save=canvas.save();
    canvas.clipRect(x+left,0,owner.getWidth(),owner.getHeight());
    paint.setColor(unplayed); canvas.drawText(text,x,y,paint); paint.setColor(color);
    canvas.restoreToCount(save);
  }
  void multi(Canvas canvas, TextView owner) {
    float pos=progress(owner);
    Layout layout=owner.getLayout();
    if(pos<0 || layout==null || !owner.getText().toString().startsWith(row.text)) return;
    int i=(int)pos, n=row.text.length();
    if(i>=n || n>layout.getText().length()) return;
    int save=canvas.save();
    canvas.translate(owner.getCompoundPaddingLeft(),owner.getTotalPaddingTop());
    int line=layout.getLineForOffset(i);
    float left=layout.getPrimaryHorizontal(i);
    float right=layout.getLineForOffset(i+1)==line?layout.getPrimaryHorizontal(i+1):layout.getLineRight(line);
    clip.reset();
    if(i+1<n) layout.getSelectionPath(i+1,n,clip);
    float edge=left+(right-left)*(pos-i);
    clip.addRect(Math.min(edge,right),layout.getLineTop(line),Math.max(edge,right),layout.getLineBottom(line),Path.Direction.CW);
    canvas.clipPath(clip);
    Paint paint=owner.getPaint(); int color=paint.getColor();
    paint.setColor(unplayed); layout.draw(canvas); paint.setColor(color);
    canvas.restoreToCount(save);
  }
  static final class Multi extends TextView {
    final KaraokePaint karaoke=new KaraokePaint();
    Multi(android.content.Context context){super(context);}
    @Override protected void onDraw(Canvas canvas){super.onDraw(canvas); karaoke.multi(canvas,this);}
  }
}
