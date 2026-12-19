// Compile only in the isolated iPhone simulator benchmark with navigation-entry.js.
// Observe the actual tabs controller. Never include this in the app target.
#import <UIKit/UIKit.h>
#import <objc/runtime.h>
#import <QuartzCore/QuartzCore.h>
#import "RNSTabsNavigationState.h"

#if !TARGET_OS_SIMULATOR
#error "Navigation diagnostics require a simulator"
#endif

@interface UITabBarController (OrbitNavigationTest)
- (BOOL)addNavigationStateObserver:(id<RNSTabsNavigationStateObserver>)observer;
- (void)submitSelectionOfTabsScreenWithKey:(NSString *)key;
- (void)flushPendingUpdates;
@end

static UITabBarController *findTabs(UIViewController *controller) {
  if ([controller isKindOfClass:UITabBarController.class]) return (id)controller;
  for (UIViewController *child in controller.childViewControllers) {
    UITabBarController *tabs = findTabs(child);
    if (tabs) return tabs;
  }
  return nil;
}

static NSUInteger viewCount(UIView *view) {
  NSUInteger count = 1;
  for (UIView *child in view.subviews) count += viewCount(child);
  return count;
}

static NSNumber *milliseconds(void) {
  return @(CACurrentMediaTime() * 1000);
}

@interface OrbitNavigationObserver : NSObject <RNSTabsNavigationStateObserver>
@end

@implementation OrbitNavigationObserver {
  __weak UITabBarController *_tabs;
  NSMutableArray *_events;
  NSMutableArray<NSString *> *_keys;
  NSUInteger _selections;
  NSUInteger _framesSinceSelection;
  double _deadline;
  Method _applyMethod;
  IMP _originalApply;
}

+ (void)load {
  if (!NSProcessInfo.processInfo.environment[@"ORBIT_NAV_SIMULATOR"]) return;
  dispatch_async(dispatch_get_main_queue(), ^{
    [[OrbitNavigationObserver new] start];
  });
}

- (void)start {
  _events = [NSMutableArray array];
  _keys = [NSMutableArray array];
  _deadline = CACurrentMediaTime() + 65;
  CADisplayLink *clock = [CADisplayLink displayLinkWithTarget:self selector:@selector(tick:)];
  [clock addToRunLoop:NSRunLoop.mainRunLoop forMode:NSRunLoopCommonModes];
}

// Only the diagnostic simulator can opt into measuring RN Screens' write
// to UIKit. Time the synchronous call separately from delivery to RN Screens.
// Leave UIKit itself and the shipping Orbit target untouched.
- (void)measureSelection:(UITabBarController *)tabs {
  SEL selector = NSSelectorFromString(@"applySelectedScreenController:");
  Method method = class_getInstanceMethod(tabs.class, selector);
  if (!method || method_getNumberOfArguments(method) != 3 ||
      ![NSStringFromClass(tabs.class) isEqualToString:@"RNSTabBarController"]) {
    [NSException raise:NSInternalInconsistencyException format:@"Check the RN Screens tab API"];
  }
  _applyMethod = method;
  _originalApply = method_getImplementation(method);
  IMP original = _originalApply;
  NSMutableArray *events = _events;
  IMP measured = imp_implementationWithBlock(^(UITabBarController *controller, UIViewController *destination) {
    NSNumber *begin = milliseconds();
    ((void (*)(id, SEL, id))original)(controller, selector, destination);
    [events addObject:@[@"apply", begin, milliseconds(), @(controller.selectedIndex)]];
  });
  method_setImplementation(method, measured);
}

- (void)observeTabs {
  for (UIScene *scene in UIApplication.sharedApplication.connectedScenes) {
    if (![scene isKindOfClass:UIWindowScene.class]) continue;
    for (UIWindow *window in ((UIWindowScene *)scene).windows) {
      UITabBarController *tabs = findTabs(window.rootViewController);
      if (![tabs respondsToSelector:@selector(addNavigationStateObserver:)]) continue;
      _tabs = tabs;
      [tabs addNavigationStateObserver:self];
      if (NSProcessInfo.processInfo.environment[@"ORBIT_NAV_PHASES"]) [self measureSelection:tabs];
      return;
    }
  }
}

- (void)tick:(CADisplayLink *)clock {
  if (!_tabs) [self observeTabs];
  UITabBarController *tabs = _tabs;
  UIView *view = tabs.selectedViewController.viewIfLoaded;
  [_events addObject:@[@"frame", milliseconds(), @(clock.timestamp * 1000),
                       @(clock.targetTimestamp * 1000), @(tabs ? tabs.selectedIndex : 99),
                       @(view.window != nil)]];
  // Count only after the measured switch. Keep file I/O out of the loop.
  _framesSinceSelection++;
  if (_framesSinceSelection == 12 && _selections >= 57 && _selections <= 59 && view) {
    [_events addObject:@[@"views", @(tabs.selectedIndex), @(viewCount(view))]];
  }
  if ((_selections >= 60 && _framesSinceSelection >= 20) || CACurrentMediaTime() > _deadline) {
    [clock invalidate];
    if (_applyMethod) imp_removeBlock(method_setImplementation(_applyMethod, _originalApply));
    NSData *data = [NSJSONSerialization dataWithJSONObject:_events options:0 error:nil];
    NSString *path = [NSHomeDirectory() stringByAppendingPathComponent:@"Documents/native.json"];
    [data writeToFile:path atomically:YES];
  }
}

- (void)tabsContainer:(RNSTabBarController *)tabs
     didUpdateStateTo:(RNSTabsNavigationState *)state
          withContext:(RNSTabsNavigationStateUpdateContext *)context {
  if (context.isRepeated) return;
  if (![_keys containsObject:state.selectedScreenKey]) [_keys addObject:state.selectedScreenKey];
  [_events addObject:@[@"selection", milliseconds(), @([_keys indexOfObject:state.selectedScreenKey]),
                       @(context.actionOrigin), @(_tabs.selectedIndex)]];
  _framesSinceSelection = 0;
  _selections++;
  // Replay the observed three-tab sequence directly through RN Screens.
  // This isolates the native path from Expo and the Hermes dispatch queue.
  if (_selections < 30 || _selections >= 60 || _keys.count != 3) return;
  NSUInteger next = _selections;
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 900 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
    if (self->_selections != next || CACurrentMediaTime() >= self->_deadline) return;
    NSUInteger index = next % 3;
    [self->_events addObject:@[@"native", milliseconds(), @(index)]];
    [self->_tabs submitSelectionOfTabsScreenWithKey:self->_keys[index]];
    [self->_tabs flushPendingUpdates];
  });
}

- (void)tabsContainer:(RNSTabBarController *)tabs
  rejectedStateUpdate:(RNSTabsNavigationStateUpdateRequest *)request
         currentState:(RNSTabsNavigationState *)state
           withReason:(RNSTabsNavigationStateRejectionReason)reason {
  [_events addObject:@[@"rejected", milliseconds(), @(reason)]];
}

- (void)tabsContainer:(RNSTabBarController *)tabs
  preventedSelectionOf:(NSString *)key
          currentState:(RNSTabsNavigationState *)state {
  [_events addObject:@[@"prevented", milliseconds()]];
}
@end
