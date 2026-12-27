// Arguments must not be able to change Object.prototype (CVE-2021-44906).
module.exports = async ({ load, assert }) => {
  const parse = load('index.js');
  try {
    parse(['--_.concat.constructor.prototype.y', '123']);
    assert.equal(function () {}.y, undefined);
  } finally {
    delete Function.prototype.y;
  }
};
