Prepare a portrait JPEG
npm run instagram:prepare -- image input.png output.jpg

Prepare a square JPEG
npm run instagram:prepare -- image input.png output.jpg square

Prepare a Reel
npm run instagram:prepare -- reel input.mov output.mp4

Preview a single image
npm run instagram:preview -- --file=examples/instagram/single-image.json

Preview a carousel
npm run instagram:preview -- --file=examples/instagram/carousel.json

Preview a Reel
npm run instagram:preview -- --file=examples/instagram/reel.json

Check Instagram credentials
npm run credentials:check -- --platform=instagram

Run Instagram regression tests
npm run test:instagram-all