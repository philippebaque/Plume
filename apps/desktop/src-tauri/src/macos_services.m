#import <AppKit/AppKit.h>
#import <Foundation/Foundation.h>

extern void plume_macos_service_callback(const char *action, const char *text);

static void plume_dispatch_pboard(NSPasteboard *pboard, const char *action) {
    if (pboard == nil) {
        return;
    }
    NSString *text = [pboard stringForType:NSPasteboardTypeString];
    if (text == nil || [text length] == 0) {
        NSArray<NSString *> *items = [pboard readObjectsForClasses:@[[NSString class]] options:nil];
        if (items != nil && [items count] > 0) {
            text = items[0];
        }
    }
    if (text == nil) {
        return;
    }
    NSString *trimmed = [text stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
    if ([trimmed length] == 0) {
        return;
    }
    const char *utf8 = [text UTF8String];
    if (utf8 != NULL) {
        plume_macos_service_callback(action, utf8);
    }
}

@interface PlumeServicesProvider : NSObject
- (void)plumeStrict:(NSPasteboard *)pboard userData:(NSString *)userData error:(NSString **)error;
- (void)plumeStyleCheck:(NSPasteboard *)pboard userData:(NSString *)userData error:(NSString **)error;
- (void)plumeReformulate:(NSPasteboard *)pboard userData:(NSString *)userData error:(NSString **)error;
- (void)plumeDictionary:(NSPasteboard *)pboard userData:(NSString *)userData error:(NSString **)error;
- (void)plumeConjugation:(NSPasteboard *)pboard userData:(NSString *)userData error:(NSString **)error;
- (void)plumeSynonyms:(NSPasteboard *)pboard userData:(NSString *)userData error:(NSString **)error;
- (void)plumeAntonyms:(NSPasteboard *)pboard userData:(NSString *)userData error:(NSString **)error;
- (void)plumeEtymology:(NSPasteboard *)pboard userData:(NSString *)userData error:(NSString **)error;
@end

@implementation PlumeServicesProvider

- (void)plumeStrict:(NSPasteboard *)pboard userData:(NSString *)userData error:(NSString **)error {
    (void)userData;
    (void)error;
    plume_dispatch_pboard(pboard, "strict");
}

- (void)plumeStyleCheck:(NSPasteboard *)pboard userData:(NSString *)userData error:(NSString **)error {
    (void)userData;
    (void)error;
    plume_dispatch_pboard(pboard, "style_check");
}

- (void)plumeReformulate:(NSPasteboard *)pboard userData:(NSString *)userData error:(NSString **)error {
    (void)userData;
    (void)error;
    plume_dispatch_pboard(pboard, "reformulate");
}

- (void)plumeDictionary:(NSPasteboard *)pboard userData:(NSString *)userData error:(NSString **)error {
    (void)userData;
    (void)error;
    plume_dispatch_pboard(pboard, "dictionary");
}

- (void)plumeConjugation:(NSPasteboard *)pboard userData:(NSString *)userData error:(NSString **)error {
    (void)userData;
    (void)error;
    plume_dispatch_pboard(pboard, "conjugation");
}

- (void)plumeSynonyms:(NSPasteboard *)pboard userData:(NSString *)userData error:(NSString **)error {
    (void)userData;
    (void)error;
    plume_dispatch_pboard(pboard, "synonyms");
}

- (void)plumeAntonyms:(NSPasteboard *)pboard userData:(NSString *)userData error:(NSString **)error {
    (void)userData;
    (void)error;
    plume_dispatch_pboard(pboard, "antonyms");
}

- (void)plumeEtymology:(NSPasteboard *)pboard userData:(NSString *)userData error:(NSString **)error {
    (void)userData;
    (void)error;
    plume_dispatch_pboard(pboard, "etymology");
}

@end

// Référence statique indispensable : NSApplication.servicesProvider ne retient pas l'objet.
static PlumeServicesProvider *g_plume_services_provider = nil;

void plume_register_macos_services(void) {
    void (^registerBlock)(void) = ^{
        if (g_plume_services_provider == nil) {
            g_plume_services_provider = [[PlumeServicesProvider alloc] init];
        }
        NSApplication *app = [NSApplication sharedApplication];
        [app setServicesProvider:g_plume_services_provider];
        NSUpdateDynamicServices();
    };

    if ([NSThread isMainThread]) {
        registerBlock();
    } else {
        dispatch_async(dispatch_get_main_queue(), registerBlock);
    }
}
