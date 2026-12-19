package com.oooorange.metrogame;

import android.content.Context;
import android.os.Build;
import android.os.SystemClock;
import android.util.AttributeSet;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.webkit.WebView;

/**
 * Custom WebView tuned for landscape gameplay and Android tablet Keyboard + Mouse mode:
 * - Preserves right-click (BUTTON_SECONDARY), middle-click (BUTTON_TERTIARY),
 *   mouse hover, and scroll wheel events without Android OEM ROMs hijacking
 *   right-click into KEYCODE_BACK.
 * - Tracks last mouse pointer coordinates for fallback right-click dispatch on
 *   OEM ROMs that convert mouse right-click directly into KEYCODE_BACK.
 */
public class MetroWebView extends WebView {

    private volatile long lastSecondaryButtonTimeMs = 0L;
    private volatile float lastMouseX = -1f;
    private volatile float lastMouseY = -1f;
    private volatile boolean secondarySeenInMotion = false;

    public MetroWebView(Context context) {
        super(context);
        initView();
    }

    public MetroWebView(Context context, AttributeSet attrs) {
        super(context, attrs);
        initView();
    }

    public MetroWebView(Context context, AttributeSet attrs, int defStyleAttr) {
        super(context, attrs, defStyleAttr);
        initView();
    }

    private void initView() {
        setFocusable(true);
        setFocusableInTouchMode(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            setContextClickable(true);
        }
        setOverScrollMode(OVER_SCROLL_NEVER);
        setHorizontalScrollBarEnabled(false);
        setVerticalScrollBarEnabled(false);
    }

    public long getLastSecondaryButtonTimeMs() {
        return lastSecondaryButtonTimeMs;
    }

    public boolean consumeSecondarySeenInMotion() {
        boolean seen = secondarySeenInMotion;
        secondarySeenInMotion = false;
        return seen;
    }

    public float getLastMouseX() {
        return lastMouseX;
    }

    public float getLastMouseY() {
        return lastMouseY;
    }

    @Override
    public boolean dispatchTouchEvent(MotionEvent event) {
        trackPointer(event);
        return super.dispatchTouchEvent(event);
    }

    @Override
    public boolean dispatchGenericMotionEvent(MotionEvent event) {
        trackPointer(event);
        return super.dispatchGenericMotionEvent(event);
    }

    @Override
    public boolean onHoverEvent(MotionEvent event) {
        trackPointer(event);
        return super.onHoverEvent(event);
    }

    private void trackPointer(MotionEvent event) {
        if (event == null) return;
        int source = event.getSource();
        boolean isMouseLike = (source & InputDevice.SOURCE_MOUSE) == InputDevice.SOURCE_MOUSE
                || (source & InputDevice.SOURCE_MOUSE_RELATIVE) == InputDevice.SOURCE_MOUSE_RELATIVE
                || (source & InputDevice.SOURCE_TOUCHPAD) == InputDevice.SOURCE_TOUCHPAD
                || (event.getPointerCount() > 0 && event.getToolType(0) == MotionEvent.TOOL_TYPE_MOUSE);
        if (isMouseLike && event.getPointerCount() > 0) {
            lastMouseX = event.getX();
            lastMouseY = event.getY();
        }

        boolean isSecondary = (event.getButtonState() & MotionEvent.BUTTON_SECONDARY) != 0;
        if (!isSecondary && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            int action = event.getActionMasked();
            if ((action == MotionEvent.ACTION_BUTTON_PRESS || action == MotionEvent.ACTION_BUTTON_RELEASE)
                    && event.getActionButton() == MotionEvent.BUTTON_SECONDARY) {
                isSecondary = true;
            }
        }
        if (isSecondary) {
            lastSecondaryButtonTimeMs = SystemClock.uptimeMillis();
            secondarySeenInMotion = true;
        }
    }
}
