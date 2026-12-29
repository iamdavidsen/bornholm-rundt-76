"""Credit lines for the local web build. Includes the source list of the film."""
from pathlib import Path
import re,html
game=Path(__file__).resolve().parents[1]
src=game.parent/'film/Sources'
public=game/'public'
licenses=public/'licenses'
licenses.mkdir(exist_ok=True)
for mod,name,filename in [('three','Three','LICENSE'),('meshoptimizer','Meshoptimizer','LICENSE.md')]:
    (licenses/(name+'.txt')).write_bytes((game/'node_modules'/mod/filename).read_bytes())
links=re.findall(r'\[(.+?)\]\((https://polyhaven.com/a/[A-Za-z0-9_]+)\)',(src/'Surfaces.md').read_text())
links.extend([('Small Tree 02','https://polyhaven.com/a/tree_small_02'),('Rock 07','https://polyhaven.com/a/rock_07'),('Boulder 01','https://polyhaven.com/a/boulder_01')])
assets=' · '.join('<a href="'+link+'">'+html.escape(title)+'</a>' for title,link in sorted(links))
(public/'credits.html').write_text('''<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sources and licences · Bornholm Rundt ’76</title><link rel="icon" href="./mark.svg">
<style>
@font-face{font-family:Montserrat;src:url(./fonts/Medium.woff)}
@font-face{font-family:Track;src:url(./fonts/BlackItalic.woff)}
body{margin:0 auto;padding:6vh 7vw 12vh;background:#091c28;color:#e3e7e4;font:1rem/1.65 Montserrat,Arial,sans-serif;max-width:52rem}h1,h2{font:2rem/1.08 Track,sans-serif;color:#fff4db;text-transform:uppercase;letter-spacing:-.03em}h2{font-size:1.55rem;margin-top:2em}a{color:#ffd172;text-underline-offset:.2em;line-height:1.8}b{color:#ff5736}img{width:3.3rem;display:block;margin-bottom:1.6rem}
</style>
<body><img src="./mark.svg" alt=""><h1>Bornholm Rundt <b>’76</b></h1>
<p>An original game based on the Bornholm Rundt ’76 short film. The cars, competition and drivers are fictional. The island has been compressed and reshaped for play. The game map is unsuitable for real roads.</p>
<h2>Map and terrain</h2>
<p>© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>. The road network and coastline are adapted and offered under the <a href="https://opendatacommons.org/licenses/odbl/1-0/">Open Database Licence 1.0</a>. <a href="./world/routes.json" download>Download the game’s editable road and coastline database</a>.</p>
<p>The local grid uses east and south in game metres. From the origin at 478000 E, 6129000 N in ETRS89 / UTM zone 33N, one game metre corresponds to four projected metres. Edge coordinate arrays store centimetres and the shoreline array stores decimetres in alternating x and z values. Junction and town coordinates use game metres. Roads have been simplified, smoothed and added for racing.</p>
<p>The runway direction and location are based on the <a href="https://www.bornholms-lufthavn.dk/Media/638798666489583676/AIP%20apr%2025.pdf#page=3">Bornholm Airport aeronautical information publication, April 2025</a>. Rønne Airfield is a fictional closed practice course.</p>
<p>Indeholder grunddata fra GeoDanmark, december 2026. Aerial reference imagery from <a href="https://dataforsyningen.dk/data/skrfoto">Skråfoto</a> © Klimadatastyrelsen / DMI Kort og Grunddata. The film used 41 study windows from 23–24 March 2025, including the harbours, round church, lighthouse, quarry and castle. <a href="https://www.geodanmark.dk/home/vejledninger/vilkaar-for-data-anvendelse/">@geodanmark</a>, <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>.</p>
<p>Additional <a href="https://dataforsyningen.dk/data/danmarks-geografi---geodanmark">GeoDanmark</a> layouts and 15 Skråfoto windows guided the game. These cover Kongemindet on 9 April 2023, and Hammeren, Hammeren Fyr, Ekkodalen and farmland by Søndre Landevej on 24 March 2025. The imagery was used for reference only. The postcard pictures are game views.</p>
<p>The new road scenery draws on 16 further Skråfoto views taken on 23–24 March 2025 and GeoDanmark plans retrieved on 27 December 2026. We adapted the plans, reducing the grounds and moving entrances to fit the roads. These places include <a href="https://www.arkitekturbilleder.dk/bygning/svaneke-vandtaarn">Jørn Utzon’s Svaneke Vandtårn</a> (1952), Hasle’s historic herring smokehouses, <a href="https://www.folkekirkenbornholm.dk/kirkerne/nyker">Ny Kirke</a> and <a href="https://www.folkekirkenbornholm.dk/kirkerne/aakirkeby">Aa Kirke</a>. Torvet is an interpretation of a 1970s shopping street.</p>
<p>The lakes and lighthouse site follow the <a href="https://eng.naturstyrelsen.dk/experience-nature/explore-denmark-s-nature-with-our-guides/northern-bornholm-and-hammershus/attractions">Nature Agency’s guide to northern Bornholm</a> and <a href="https://bornholm.info/en/hammeren-fyr/">Destination Bornholm</a>. Inland studies include <a href="https://lex.dk/Rytterkn%C3%A6gten">Rytterknægten</a> and <a href="https://www.visitdenmark.dk/danmark/explore/ekkodalen-gdk614995">Ekkodalen</a>. The roads, circuits, forecourts, ports and farmsteads take liberties with scale and layout for driving.</p>
<p>Regional height data from <a href="https://registry.opendata.aws/copernicus-dem/">Copernicus GLO-30</a> were reprojected, filtered and reshaped. Terrain produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. <a href="https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM">Copernicus DEM</a>.</p>
<p>Land cover adapted from the <a href="https://doi.org/10.5281/zenodo.7254221">ESA WorldCover project 2021 v200</a>, <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. We changed the scale, boundaries and classification and added fields, streets and vegetation.</p>
<h2>Vehicles and environment</h2>
<p>Original Blender models, fictional teams, liveries and audio adapted from the film production. The air battle uses game adaptations of the jets, ships and effects from <em>Third Light</em> and <em>Inversion</em>. World geometry, driving dynamics, racing intelligence, engine simulation, player controls and interface were prepared for this real-time edition.</p>
<p>The art library includes public-domain material scans, vegetation and skies from the <a href="https://polyhaven.com/license">Poly Haven CC0 collection</a>. These pages identify the original artists.</p><p>'''+assets+'''</p>
<h2>Software</h2>
<p>Rendered with <a href="https://threejs.org/">Three.js</a>, <a href="./licenses/Three.txt">MIT licence</a>. Geometry compression and decoding by <a href="https://github.com/zeux/meshoptimizer">meshoptimizer</a>, <a href="./licenses/Meshoptimizer.txt">MIT licence</a>. Typography by The Montserrat Project Authors, <a href="./fonts/OFL.txt">SIL Open Font Licence 1.1</a>.</p>
<h2>Local progress</h2>
<p>The game keeps your progress and preferences in this browser’s local storage for this address. There is no account or online leaderboard. Keyboard, controller and touch input are processed on this device.</p></body></html>''')
