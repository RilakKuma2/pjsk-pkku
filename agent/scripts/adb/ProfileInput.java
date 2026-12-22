import android.app.UiAutomation;
import android.os.Bundle;
import android.util.Base64;
import android.os.HandlerThread;
import android.os.Looper;
import android.os.SystemClock;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityWindowInfo;
import android.graphics.Rect;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.List;

// Short-lived ADB shell process. Uses Android UI automation, no APK or keyboard installation.
public final class ProfileInput {
    static final String GAME="com.sega.pjsekai";
    static UiAutomation ui;
    static AccessibilityNodeInfo root(){
        AccessibilityNodeInfo node=ui.getRootInActiveWindow();
        if(node!=null && GAME.contentEquals(String.valueOf(node.getPackageName()))) return node;
        List<AccessibilityWindowInfo> windows=ui.getWindows();
        if(windows!=null){
            for(AccessibilityWindowInfo w:windows){
                AccessibilityNodeInfo r=w.getRoot();
                if(r!=null && GAME.contentEquals(String.valueOf(r.getPackageName()))) return r;
            }
        }
        throw new IllegalStateException("wrong foreground");
    }
    static AccessibilityNodeInfo edit(){
        AccessibilityNodeInfo node=root().findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
        if(node==null || !node.isEditable() || node.isPassword() || !GAME.contentEquals(String.valueOf(node.getPackageName()))) throw new IllegalStateException("no profile input");
        Rect b=new Rect();
        node.getBoundsInScreen(b);
        if(b.top<400 || b.right<700)throw new IllegalStateException("unexpected keyboard layout");
        return node;
    }
    static void text(String value){
        if(value.isEmpty() || value.length()>60)throw new IllegalArgumentException("text length");
        Bundle message=new Bundle();
        message.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,value);
        if(!edit().performAction(AccessibilityNodeInfo.ACTION_SET_TEXT,message))throw new IllegalStateException("set text rejected");
        SystemClock.sleep(45);
        AccessibilityNodeInfo check=edit();
        if(!check.refresh() || !value.contentEquals(String.valueOf(check.getText())))throw new IllegalStateException("text verification");
    }
    static void accept(String value){
        if(!value.contentEquals(String.valueOf(edit().getText())))throw new IllegalStateException("text changed");
        for(AccessibilityNodeInfo button:root().findAccessibilityNodeInfosByText("OK")){
            if("OK".contentEquals(String.valueOf(button.getText())) && button.isClickable()
                && button.performAction(AccessibilityNodeInfo.ACTION_CLICK))return;
        }
        throw new IllegalStateException("native OK not found");
    }
    static void finger(long down,int action,float x,float y){
        MotionEvent e=MotionEvent.obtain(down,SystemClock.uptimeMillis(),action,x,y,0);
        e.setSource(InputDevice.SOURCE_TOUCHSCREEN);
        try{if(!ui.injectInputEvent(e,true))throw new IllegalStateException("touch rejected");}
        finally{e.recycle();}
    }
    static void gesture(String[] p){
        long start=SystemClock.uptimeMillis();
        float x=Float.parseFloat(p[1]),y=Float.parseFloat(p[2]);
        finger(start,0,x,y);
        try{
            SystemClock.sleep(33);
            for(int i=3;i<p.length;i+=2){
                x=Float.parseFloat(p[i]); y=Float.parseFloat(p[i+1]);
                finger(start,2,x,y);SystemClock.sleep(23);
            }
            SystemClock.sleep(16);
        }finally{finger(start,1,x,y);}
    }
    public static void main(String[] args)throws Exception{
        Looper.prepareMainLooper();
        HandlerThread thread=new HandlerThread("profile-ui");
        thread.start();
        try{
            Class<?> remote=Class.forName("android.app.IUiAutomationConnection");
            Object conn=Class.forName("android.app.UiAutomationConnection").getConstructor().newInstance();
            ui=UiAutomation.class.getConstructor(Looper.class,remote).newInstance(thread.getLooper(),conn);
            UiAutomation.class.getMethod("connect",int.class).invoke(ui,UiAutomation.FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES);
            BufferedReader in=new BufferedReader(new InputStreamReader(System.in,StandardCharsets.UTF_8));
            System.out.println("READY");
            for(String line;(line=in.readLine())!=null;){
                if(line.equals("quit"))break;
                try{
                    if(line.startsWith("text64 "))text(new String(Base64.decode(line.substring(7),Base64.NO_WRAP),StandardCharsets.UTF_8));
                    else if(line.startsWith("accept64 "))accept(new String(Base64.decode(line.substring(9),Base64.NO_WRAP),StandardCharsets.UTF_8));
                    else if(line.startsWith("text "))text(line.substring(5));
                    else if(line.startsWith("accept "))accept(line.substring(7));
                    else if(line.startsWith("touch "))gesture(line.split(" "));
                    else if(line.equals("check")){if(ui==null)throw new IllegalStateException("ui not connected");}
                    else throw new IllegalArgumentException("unknown command");
                    System.out.println("OK");
                }catch(Exception e){System.out.println("ERR "+e);}
            }
        }finally{
            if(ui!=null)UiAutomation.class.getMethod("disconnect").invoke(ui);
            thread.quitSafely();
        }
    }
}
