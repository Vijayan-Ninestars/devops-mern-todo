class ApiError extends Error {
	constructor(statusCode, message, details = null) {
		super(message);
		this.statusCode = statusCode;
		this.details = details;
	}

	static badRequest(message, details) {
		return new ApiError(400, message, details);
	}

	static notFound(message = 'Not found') { // DEMO BUG: default message changed
		return new ApiError(404, message);
	}
}

module.exports = ApiError;
