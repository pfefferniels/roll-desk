//
// A way into roll-image-parser that takes the green channel of a scan
// from memory rather than an uncompressed TIFF from disk, so that it can
// be compiled to WebAssembly and fed in the browser, a band of rows at a
// time, from a TIFF the editor picks or from the tiles of an IIIF image
// service. What it reports is what tiff2holes prints: the analysis that
// linked-rolls' readFromStanfordAton reads.
//
// The caller allocates the image with rip_begin, writes each row into the
// memory rip_row points at, and asks for the analysis with rip_analyse.
//

#include "RollImage.h"

#include <emscripten/emscripten.h>

#include <sstream>
#include <string>

using namespace rip;

namespace {

class BufferRollImage : public RollImage {
	public:
		void allocate(ulongint rows, ulongint cols) {
			setRows(rows);
			setCols(cols);
			monochrome.assign(rows, std::vector<ucharint>(cols));
		}

		// What RollImage::loadGreenChannel does once the pixels are read.
		void classifyPixels(int threshold) {
			setThreshold(threshold);
			ulongint rows = getRows();
			ulongint cols = getCols();
			pixelType.resize(rows);
			for (ulongint r=0; r<rows; r++) {
				pixelType[r].resize(cols);
				for (ulongint c=0; c<cols; c++) {
					pixelType[r][c] = aboveThreshold(monochrome[r][c], getThreshold())
						? PIX_NONPAPER
						: PIX_PAPER;
				}
			}
		}
};

BufferRollImage* roll = nullptr;
std::string report;

} // end anonymous namespace

extern "C" {

// The roll types tiff2holes knows, in the order of its options.
enum RollType { RED_WELTE = 0, GREEN_WELTE = 1, LICENSEE = 2, NOTE_65 = 3, NOTE_88 = 4 };

EMSCRIPTEN_KEEPALIVE
int rip_begin(unsigned rows, unsigned cols) {
	delete roll;
	report.clear();
	roll = new BufferRollImage;
	roll->allocate(rows, cols);
	return 1;
}

// Where the caller writes row `row` of the green channel, `cols` bytes long.
EMSCRIPTEN_KEEPALIVE
ucharint* rip_row(unsigned row) {
	return roll->monochrome[row].data();
}

EMSCRIPTEN_KEEPALIVE
const char* rip_analyse(int rollType, int threshold, double aspect) {
	switch (rollType) {
		case GREEN_WELTE: roll->setRollTypeGreenWelte(); break;
		case LICENSEE:    roll->setRollTypeLicensee();   break;
		case NOTE_65:     roll->setRollType65Note();     break;
		case NOTE_88:     roll->setRollType88Note();     break;
		default:          roll->setRollTypeRedWelte();   break;
	}
	roll->setAspectRatioThreshold(aspect);
	roll->setDebugOn();
	roll->setWarningOn();
	roll->classifyPixels(threshold);
	roll->analyze();

	std::stringstream out;
	roll->printRollImageProperties(out);
	report = out.str();
	return report.c_str();
}

EMSCRIPTEN_KEEPALIVE
void rip_end(void) {
	delete roll;
	roll = nullptr;
	report.clear();
	report.shrink_to_fit();
}

} // extern "C"
