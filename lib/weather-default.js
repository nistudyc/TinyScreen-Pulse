'use strict';

const defaultCity='北京';
function defaultLocation(city){
  if(/^佛山市?$/.test(city))return {city,lat:23.02,lon:113.12};
  return /^(?:北京市?|beijing)$/i.test(city) ? {city,lat:39.9042,lon:116.4074} : null;
}
module.exports={defaultCity,defaultLocation};
