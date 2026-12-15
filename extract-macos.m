#import <AppKit/AppKit.h>
#import <ImageIO/ImageIO.h>
#import <PDFKit/PDFKit.h>
#import <Vision/Vision.h>

static NSString *recognize(CGImageRef image) {
    if (!image) return nil;
    VNRecognizeTextRequest *request = [VNRecognizeTextRequest new];
    request.recognitionLevel = VNRequestTextRecognitionLevelAccurate;
    request.usesCPUOnly = YES;
    VNImageRequestHandler *handler = [[VNImageRequestHandler alloc] initWithCGImage:image options:@{}];
    NSError *error = nil;
    if (![handler performRequests:@[request] error:&error]) {
        fprintf(stderr, "Vision OCR failed (%s %ld).\n", error.domain.UTF8String, (long)error.code);
        return nil;
    }

    NSMutableArray<NSString *> *lines = [NSMutableArray array];
    for (VNRecognizedTextObservation *observation in request.results) {
        NSString *line = [observation topCandidates:1].firstObject.string;
        if (line) [lines addObject:line];
    }
    return [lines componentsJoinedByString:@"\n"];
}

static NSString *readPDF(NSURL *url) {
    PDFDocument *document = [[PDFDocument alloc] initWithURL:url];
    if (!document || document.isLocked || document.pageCount == 0) return nil;

    NSMutableArray<NSString *> *pages = [NSMutableArray array];
    for (NSUInteger index = 0; index < document.pageCount; index++) {
        @autoreleasepool {
            PDFPage *page = [document pageAtIndex:index];
            NSString *text = page.string;
            if (![text stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet].length) {
                NSImage *thumbnail = [page thumbnailOfSize:NSMakeSize(1800, 1800) forBox:kPDFDisplayBoxCropBox];
                CGImageRef image = [thumbnail CGImageForProposedRect:NULL context:nil hints:nil];
                text = recognize(image);
            }
            if (text) {
                [pages addObject:text];
            } else {
                fprintf(stderr, "Page %lu: OCR or page read failed.\n", (unsigned long)index + 1);
            }
        }
    }
    return [pages componentsJoinedByString:@"\n\n"];
}

static NSString *readImage(NSURL *url) {
    CGImageSourceRef source = CGImageSourceCreateWithURL((__bridge CFURLRef)url, NULL);
    if (!source) return nil;
    CGImageRef image = CGImageSourceCreateImageAtIndex(source, 0, NULL);
    CFRelease(source);
    NSString *text = recognize(image);
    if (image) CGImageRelease(image);
    return text;
}

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        if (argc != 3) return 1;
        NSURL *url = [NSURL fileURLWithPath:[NSString stringWithUTF8String:argv[2]]];
        NSString *text = strcmp(argv[1], "pdf") == 0 ? readPDF(url) : readImage(url);
        if (!text) return 1;
        NSData *data = [text dataUsingEncoding:NSUTF8StringEncoding];
        fwrite(data.bytes, 1, data.length, stdout);
        return 0;
    }
}
