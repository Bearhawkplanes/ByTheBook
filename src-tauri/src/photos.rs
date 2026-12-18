//! Shrinking pictures on the way in: phone photos are 4-12 MB, a checklist only needs ~2560 px.
//! Also turns photos the right way up (EXIF orientation) and makes small previews for galleries.

use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::metadata::Orientation;
use image::{DynamicImage, ImageDecoder, ImageFormat, ImageReader};
use std::io::Cursor;

pub const MAX_SIDE: u32 = 2560;
pub const THUMB_SIDE: u32 = 480;

pub struct Processed {
    pub data: Vec<u8>,
    /// true when the picture was re-encoded as JPEG (its name and type change).
    pub converted: bool,
    pub thumb: Option<Vec<u8>>,
}

fn decode(data: &[u8]) -> Option<(DynamicImage, ImageFormat, bool)> {
    let reader = ImageReader::new(Cursor::new(data)).with_guessed_format().ok()?;
    let fmt = reader.format()?;
    let mut dec = reader.into_decoder().ok()?;
    let orient = dec.orientation().unwrap_or(Orientation::NoTransforms);
    let mut img = DynamicImage::from_decoder(dec).ok()?;
    img.apply_orientation(orient);
    Some((img, fmt, orient != Orientation::NoTransforms))
}

fn jpeg(img: &DynamicImage, quality: u8) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    JpegEncoder::new_with_quality(&mut out, quality).encode_image(&img.to_rgb8()).ok()?;
    Some(out)
}

/// A small JPEG preview (THUMB_SIDE) of a picture, for strips and grids. None when it is not a picture.
pub fn preview(data: &[u8]) -> Option<Vec<u8>> {
    let (img, _, _) = decode(data)?;
    jpeg(&img.thumbnail(THUMB_SIDE, THUMB_SIDE), 80)
}

/// `shrink`: make big pictures smaller. `thumb`: also return a small JPEG preview.
/// Anything that cannot be read as a picture is passed through unchanged.
pub fn process(data: Vec<u8>, shrink: bool, thumb: bool) -> Processed {
    if !shrink && !thumb {
        return Processed { data, converted: false, thumb: None };
    }
    let Some((img, fmt, rotated)) = decode(&data) else {
        return Processed { data, converted: false, thumb: None };
    };
    let preview = if thumb { jpeg(&img.thumbnail(THUMB_SIDE, THUMB_SIDE), 80) } else { None };
    if !shrink || fmt == ImageFormat::Gif {
        return Processed { data, converted: false, thumb: preview };
    }
    let big = img.width() > MAX_SIDE || img.height() > MAX_SIDE;
    // Keep the original when it is already a sensible size: re-encoding only loses quality.
    let keep = !big
        && !rotated
        && (fmt == ImageFormat::Jpeg || (fmt == ImageFormat::Png && data.len() <= 3_000_000) || data.len() <= 1_500_000);
    if keep {
        return Processed { data, converted: false, thumb: preview };
    }
    let img = if big { img.resize(MAX_SIDE, MAX_SIDE, FilterType::CatmullRom) } else { img };
    match jpeg(&img, 86) {
        Some(out) if out.len() < data.len() || big || rotated => Processed { data: out, converted: true, thumb: preview },
        _ => Processed { data, converted: false, thumb: preview },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageBuffer, Rgb};

    fn png(w: u32, h: u32) -> Vec<u8> {
        let img = ImageBuffer::from_fn(w, h, |x, y| Rgb([(x % 251) as u8, (y % 241) as u8, ((x * y) % 239) as u8]));
        let mut out = Vec::new();
        DynamicImage::ImageRgb8(img).write_to(&mut Cursor::new(&mut out), ImageFormat::Png).unwrap();
        out
    }

    #[test]
    fn big_pictures_shrink_small_ones_stay() {
        let big = process(png(4000, 3000), true, true);
        assert!(big.converted);
        let (img, fmt, _) = decode(&big.data).unwrap();
        assert_eq!(fmt, ImageFormat::Jpeg);
        assert_eq!((img.width(), img.height()), (2560, 1920));
        let (t, _, _) = decode(&big.thumb.unwrap()).unwrap();
        assert_eq!(t.width(), 480);

        let small = png(300, 200);
        let p = process(small.clone(), true, false);
        assert!(!p.converted);
        assert_eq!(p.data, small);
    }

    #[test]
    fn not_a_picture_passes_through() {
        let p = process(b"%PDF-1.4 hello".to_vec(), true, true);
        assert!(!p.converted && p.thumb.is_none());
    }
}
