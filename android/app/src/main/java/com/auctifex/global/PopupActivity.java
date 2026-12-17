package com.auctifex.global;

import android.os.Bundle;
import android.view.Gravity;
import android.view.Window;
import android.view.WindowManager;

/** The same app in a window that sits over whatever is open, such as LinkedIn. */
public class PopupActivity extends MainActivity {
    @Override
    protected void onCreate(Bundle state) {
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        super.onCreate(state);
        setFinishOnTouchOutside(true);
        WindowManager.LayoutParams size = getWindow().getAttributes();
        size.width = (int) (getResources().getDisplayMetrics().widthPixels * 0.94f);
        size.height = (int) (getResources().getDisplayMetrics().heightPixels * 0.75f);
        size.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
        getWindow().setAttributes(size);
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
    }
}
