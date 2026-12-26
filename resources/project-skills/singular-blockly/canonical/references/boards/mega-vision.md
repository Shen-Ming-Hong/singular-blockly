# Vision sensor blocks for board `mega`

### huskylens_count_arrows
value Number. HUSKYLENS detected arrows count - Get the count of arrows detected by HUSKYLENS
`{"type":"huskylens_count_arrows"}`

### huskylens_count_blocks
value Number. HUSKYLENS detected blocks count - Get the count of blocks detected by HUSKYLENS
`{"type":"huskylens_count_blocks"}`

### huskylens_count_blocks_id
value Number. HUSKYLENS block count with ID ? - Get the count of blocks with specific ID
inputs: ID (value Number)
`{"type":"huskylens_count_blocks_id","inputs":{"ID":{"shadow":{"type":"math_number","fields":{"NUM":1}}}}}`

### huskylens_forget
statement. Let HUSKYLENS forget all learned - Clear all learned objects from HUSKYLENS (only for Object Classification mode)
`{"type":"huskylens_forget"}`

### huskylens_get_arrow_info
value Number. Get arrow ? 's X Origin - Get information of specified arrow (origin, target or ID)
inputs: INDEX (value Number)
fields: INFO_TYPE = ID | xOrigin | xTarget | yOrigin | yTarget
`{"type":"huskylens_get_arrow_info","fields":{"INFO_TYPE":"xOrigin"},"inputs":{"INDEX":{"shadow":{"type":"math_number","fields":{"NUM":0}}}}}`

### huskylens_get_block_id
value Number. get block with ID ? index ? X Center - Get position, size or ID info of a block with specific ID
inputs: ID (value Number), INDEX (value Number)
fields: INFO_TYPE = height | ID | width | xCenter | yCenter
`{"type":"huskylens_get_block_id","fields":{"INFO_TYPE":"xCenter"},"inputs":{"ID":{"shadow":{"type":"math_number","fields":{"NUM":1}}},"INDEX":{"shadow":{"type":"math_number","fields":{"NUM":0}}}}}`

### huskylens_get_block_info
value Number. Get block ? 's X Center - Get information of specified block (position, size or ID)
inputs: INDEX (value Number)
fields: INFO_TYPE = height | ID | width | xCenter | yCenter
`{"type":"huskylens_get_block_info","fields":{"INFO_TYPE":"xCenter"},"inputs":{"INDEX":{"shadow":{"type":"math_number","fields":{"NUM":0}}}}}`

### huskylens_init_i2c
statement. Initialize HUSKYLENS (I2C) - Initialize HUSKYLENS smart camera using I2C
`{"type":"huskylens_init_i2c"}`

### huskylens_init_uart
statement. Initialize HUSKYLENS (UART) Connect to HuskyLens TX → D2 (PWM) Connect to HuskyLens RX → D3 (PWM) - Initialize HUSKYLENS smart camera using UART, set RX/TX pins
fields: RX_PIN, TX_PIN = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 | 22 | 23 | 24 | 25 | 26 | 27 | 28 | 29 | 30 | 31 | 32 | 33 | 34 | 35 | 36 | 37 | 38 | 39 | 40 | 41 | 42 | 43 | 44 | 45 | 46 | 47 | 48 | 49 | 50 | 51 | 52 | 53
`{"type":"huskylens_init_uart","fields":{"RX_PIN":"2","TX_PIN":"3"}}`

### huskylens_is_learned
value Boolean. HUSKYLENS has learned objects - Check if HUSKYLENS has learned any objects
`{"type":"huskylens_is_learned"}`

### huskylens_learn
statement. Let HUSKYLENS learn ID ? - Let HUSKYLENS learn object with specified ID (only for Object Classification mode)
inputs: ID (value Number)
`{"type":"huskylens_learn","inputs":{"ID":{"shadow":{"type":"math_number","fields":{"NUM":1}}}}}`

### huskylens_request
statement. Request HUSKYLENS recognition result - Request latest recognition results from HUSKYLENS
`{"type":"huskylens_request"}`

### huskylens_request_blocks_id
statement. request HUSKYLENS blocks with ID ? - Request only blocks with specific ID for better efficiency
inputs: ID (value Number)
`{"type":"huskylens_request_blocks_id","inputs":{"ID":{"shadow":{"type":"math_number","fields":{"NUM":1}}}}}`

### huskylens_set_algorithm
statement. Set HUSKYLENS algorithm to Face Recognition - Set the recognition algorithm used by HUSKYLENS
fields: ALGORITHM = ALGORITHM_COLOR_RECOGNITION | ALGORITHM_FACE_RECOGNITION | ALGORITHM_LINE_TRACKING | ALGORITHM_OBJECT_CLASSIFICATION | ALGORITHM_OBJECT_RECOGNITION | ALGORITHM_OBJECT_TRACKING | ALGORITHM_TAG_RECOGNITION
`{"type":"huskylens_set_algorithm","fields":{"ALGORITHM":"ALGORITHM_FACE_RECOGNITION"}}`

### pixetto_apriltag_detect
value Boolean. Pixetto Detect AprilTag Tag ID ? - Detect if Pixetto detects an AprilTag with specified ID
inputs: TAG_ID (value Number)
`{"type":"pixetto_apriltag_detect","inputs":{"TAG_ID":{"shadow":{"type":"math_number","fields":{"NUM":0}}}}}`

### pixetto_color_detect
value Boolean. Pixetto Detect Color Color Red - Detect if Pixetto detects an object of specified color
fields: COLOR = BLACK | BLUE | GREEN | ORANGE | PURPLE | RED | WHITE | YELLOW
`{"type":"pixetto_color_detect","fields":{"COLOR":"RED"}}`

### pixetto_face_detect
value Boolean. Pixetto Detect Face - Detect if Pixetto detects a face
`{"type":"pixetto_face_detect"}`

### pixetto_get_func_id
value Number. Pixetto Get Function ID - Get the current function ID used by Pixetto (color detection, shape detection, etc.)
`{"type":"pixetto_get_func_id"}`

### pixetto_get_position
value Number. Pixetto Get Detected Object Coordinate X Coordinate - Get position or size information of detected object by Pixetto
fields: POSITION_TYPE = HEIGHT | WIDTH | X | Y
`{"type":"pixetto_get_position","fields":{"POSITION_TYPE":"X"}}`

### pixetto_get_type_id
value Number. Pixetto Get Type ID - Get the type ID of detected object by Pixetto (color, shape, etc.)
`{"type":"pixetto_get_type_id"}`

### pixetto_handwritten_digit
value Boolean. Pixetto Recognize Handwritten Digit Digit ? - Detect if Pixetto recognizes a specified handwritten digit
inputs: DIGIT (value Number)
`{"type":"pixetto_handwritten_digit","inputs":{"DIGIT":{"shadow":{"type":"math_number","fields":{"NUM":0}}}}}`

### pixetto_init
statement. Initialize Pixetto Smart Camera RX Pin D0 (RX0) TX Pin D0 (RX0) - Initialize Pixetto smart camera and set UART communication pins
fields: RX_PIN, TX_PIN = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 | 22 | 23 | 24 | 25 | 26 | 27 | 28 | 29 | 30 | 31 | 32 | 33 | 34 | 35 | 36 | 37 | 38 | 39 | 40 | 41 | 42 | 43 | 44 | 45 | 46 | 47 | 48 | 49 | 50 | 51 | 52 | 53
`{"type":"pixetto_init","fields":{"RX_PIN":"0","TX_PIN":"0"}}`

### pixetto_is_detected
value Boolean. Pixetto Object Detected - Detect if Pixetto detects any object
`{"type":"pixetto_is_detected"}`

### pixetto_neural_network
value Boolean. Pixetto Neural Network Recognition Class ID ? - Detect if Pixetto neural network recognizes an object of specified class
inputs: CLASS_ID (value Number)
`{"type":"pixetto_neural_network","inputs":{"CLASS_ID":{"shadow":{"type":"math_number","fields":{"NUM":0}}}}}`

### pixetto_road_detect
value Number. Pixetto Road Detection Information Center X - Get road detection related information from Pixetto
fields: ROAD_INFO = CENTER_X | CENTER_Y | LEFT_X | RIGHT_X
`{"type":"pixetto_road_detect","fields":{"ROAD_INFO":"CENTER_X"}}`

### pixetto_set_mode
statement. Set Pixetto Function Mode Mode Color Detection - Set functional mode of Pixetto smart camera
fields: MODE = APRILTAG_DETECTION | BALL_DETECTION | COLOR_DETECTION | FACE_DETECTION | HANDWRITTEN_DIGIT | NEURAL_NETWORK | ROAD_DETECTION | SHAPE_DETECTION | TEMPLATE_MATCHING
`{"type":"pixetto_set_mode","fields":{"MODE":"COLOR_DETECTION"}}`

### pixetto_shape_detect
value Boolean. Pixetto Detect Shape Shape Triangle - Detect if Pixetto detects an object of specified shape
fields: SHAPE = CIRCLE | HEXAGON | PENTAGON | RECTANGLE | TRIANGLE
`{"type":"pixetto_shape_detect","fields":{"SHAPE":"TRIANGLE"}}`
