// Linked into local simulator builds only. simctl launch returns a PID before
// SwiftUI installs the app's window. Wait for the active scene and two refreshes.
// The marker lives in this app's temporary directory and contains no app data.
@import UIKit;
@import QuartzCore;
#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>

// Simulator-only input. Deliver a user-submitted UTF-8 string directly to
// the active key input. Never inspect field contents or the system pasteboard.
static BOOL InsertInResponder(UIView *view, NSString *text) {
    if (view.isFirstResponder && [view conformsToProtocol:@protocol(UIKeyInput)]) {
        [(id<UIKeyInput>)view insertText:text];
        return YES;
    }
    for (UIView *child in view.subviews) {
        if (InsertInResponder(child, text)) return YES;
    }
    return NO;
}

static BOOL InsertText(NSString *text) {
    if (text.length == 0) return NO;
    for (UIScene *scene in UIApplication.sharedApplication.connectedScenes) {
        if (![scene isKindOfClass:UIWindowScene.class] ||
            scene.activationState != UISceneActivationStateForegroundActive) continue;
        UIWindow *window = ((UIWindowScene *)scene).keyWindow;
        if (window && InsertInResponder(window, text)) return YES;
    }
    return NO;
}

// SpringBoard may already be showing the new frame while UIKit is still
// rotating the window and suppressing taps. Query only the active geometry.
static uint8_t WindowOrientation(void) {
    for (UIScene *scene in UIApplication.sharedApplication.connectedScenes) {
        if (![scene isKindOfClass:UIWindowScene.class] ||
            scene.activationState != UISceneActivationStateForegroundActive) continue;
        UIWindow *window = ((UIWindowScene *)scene).keyWindow;
        UIViewController *root = window.rootViewController;
        if (!root || root.transitionCoordinator || !window.userInteractionEnabled) continue;
        // During system rotation this can remain true even when both the
        // window and root view have reached their final size.
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
        if (UIApplication.sharedApplication.isIgnoringInteractionEvents) return 0;
#pragma clang diagnostic pop
        CGSize size = window.bounds.size;
        if (size.width && size.height) return size.width > size.height ? 2 : 1;
    }
    return 0;
}

// Both pipe names are unlinked by the launcher immediately after opening.
// Fixed-size frames fit in PIPE_BUF. A late query cannot be joined to text.
static void CreateInputChannel(NSString *path) {
    static dispatch_source_t source;
    NSString *request = [path stringByAppendingString:@".input"];
    NSString *response = [path stringByAppendingString:@".result"];
    if (mkfifo(request.fileSystemRepresentation, 0600) != 0 ||
        mkfifo(response.fileSystemRepresentation, 0600) != 0) return;
    int reader = open(request.fileSystemRepresentation, O_RDWR | O_NONBLOCK);
    int writer = open(response.fileSystemRepresentation, O_RDWR | O_NONBLOCK);
    if (reader < 0 || writer < 0) {
        if (reader >= 0) close(reader);
        if (writer >= 0) close(writer);
        return;
    }
    source = dispatch_source_create(DISPATCH_SOURCE_TYPE_READ, reader, 0, dispatch_get_main_queue());
    dispatch_source_set_event_handler(source, ^{
        uint8_t packet[4 + 2 + 480];
        ssize_t size = read(reader, packet, sizeof(packet));
        if (size != sizeof(packet)) return;
        NSUInteger count = packet[4] + (packet[5] << 8);
        if (!count) {
            packet[4] = WindowOrientation();
        } else {
            if (count > 480) return;
            NSString *text = [[NSString alloc] initWithBytes:packet + 6 length:count
                                                   encoding:NSUTF8StringEncoding];
            packet[4] = InsertText(text) ? 1 : 0;
        }
        write(writer, packet, 5);
    });
    dispatch_resume(source);
}

@interface PocketFrameObserver : NSObject
@end
@implementation PocketFrameObserver
+ (void)load {
    [[NSNotificationCenter defaultCenter] addObserver:self
        selector:@selector(active:) name:UIApplicationDidBecomeActiveNotification object:nil];
}
+ (void)active:(NSNotification *)notification {
    [[NSNotificationCenter defaultCenter] removeObserver:self];
    CADisplayLink *link = [CADisplayLink displayLinkWithTarget:self selector:@selector(frame:)];
    [link addToRunLoop:NSRunLoop.mainRunLoop forMode:NSRunLoopCommonModes];
}
+ (void)frame:(CADisplayLink *)link {
    static int ticks = 0;
    if (++ticks < 2) return;
    [link invalidate];
    NSString *token = NSProcessInfo.processInfo.environment[@"POCKET_FRAME"];
    if (token && [[NSUUID alloc] initWithUUIDString:token]) {
        NSString *path = [NSTemporaryDirectory() stringByAppendingPathComponent:token];
        CreateInputChannel(path);
        [[NSFileManager defaultManager] createFileAtPath:path contents:nil attributes:nil];
    }
}
@end
