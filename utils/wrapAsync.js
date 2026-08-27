// custom error handling middleware : when something went wrong enter
//  into our DB we show our custom error

module.exports = (fn) => {
    return (req, res, next) => {
        fn(req, res, next).catch(next);
    };
};