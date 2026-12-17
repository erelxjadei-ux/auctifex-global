package com.auctifex.global;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.PixelFormat;
import android.os.Build;
import android.os.IBinder;
import android.provider.Settings;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.WindowManager;
import android.widget.ImageView;

/** A small round button that stays on top of other apps and opens AUCTIFEX. */
public class BubbleService extends Service {
    static volatile boolean running;
    private static final String STOP = "stop";
    private WindowManager windows;
    private ImageView bubble;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        showNotification();
        if ((intent != null && STOP.equals(intent.getAction())) || !Settings.canDrawOverlays(this)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (bubble == null) addBubble();
        running = true;
        return START_STICKY;
    }

    private void showNotification() {
        String channel = "bubble";
        if (Build.VERSION.SDK_INT >= 26) {
            getSystemService(NotificationManager.class).createNotificationChannel(
                    new NotificationChannel(channel, "Floating button", NotificationManager.IMPORTANCE_LOW));
        }
        PendingIntent stop = PendingIntent.getService(this, 0,
                new Intent(this, BubbleService.class).setAction(STOP), PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder builder = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, channel)
                : new Notification.Builder(this);
        Notification notification = builder
                .setSmallIcon(R.drawable.icon)
                .setContentTitle("AUCTIFEX floating button is on")
                .setContentText("Tap to turn it off")
                .setContentIntent(stop)
                .build();
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(1, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(1, notification);
        }
    }

    private void addBubble() {
        windows = getSystemService(WindowManager.class);
        int size = (int) (56 * getResources().getDisplayMetrics().density);
        WindowManager.LayoutParams place = new WindowManager.LayoutParams(size, size,
                Build.VERSION.SDK_INT >= 26
                        ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                        : WindowManager.LayoutParams.TYPE_PHONE,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
                PixelFormat.TRANSLUCENT);
        place.gravity = Gravity.TOP | Gravity.START;
        place.x = 0;
        place.y = getResources().getDisplayMetrics().heightPixels / 3;

        bubble = new ImageView(this);
        bubble.setImageResource(R.drawable.icon);
        bubble.setContentDescription("Open AUCTIFEX");
        int slop = ViewConfiguration.get(this).getScaledTouchSlop();
        bubble.setOnTouchListener(new View.OnTouchListener() {
            private float downX, downY;
            private int startX, startY;
            private boolean moved;

            @Override
            public boolean onTouch(View view, MotionEvent event) {
                switch (event.getAction()) {
                    case MotionEvent.ACTION_DOWN:
                        downX = event.getRawX();
                        downY = event.getRawY();
                        startX = place.x;
                        startY = place.y;
                        moved = false;
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        float dx = event.getRawX() - downX;
                        float dy = event.getRawY() - downY;
                        if (Math.abs(dx) > slop || Math.abs(dy) > slop) moved = true;
                        if (moved) {
                            place.x = startX + (int) dx;
                            place.y = startY + (int) dy;
                            windows.updateViewLayout(bubble, place);
                        }
                        return true;
                    case MotionEvent.ACTION_UP:
                        if (!moved) open();
                        return true;
                    default:
                        return false;
                }
            }
        });
        windows.addView(bubble, place);
    }

    private void open() {
        startActivity(new Intent(this, PopupActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    }

    @Override
    public void onDestroy() {
        running = false;
        if (bubble != null) windows.removeView(bubble);
        bubble = null;
        super.onDestroy();
    }
}
