# Blocks for board `txt`

Copy the JSON line of a block, then change only the listed fields and inputs.

### math_number
value Number. 0 - A number.
fields: NUM = number
`{"type":"math_number","fields":{"NUM":0}}`

### text
value String. " " - A letter, word, or line of text.
`{"type":"text","fields":{"TEXT":""}}`

### variables_get
value. item - Returns the value of this variable.
`{"type":"variables_get","fields":{"VAR":{"id":"your-variable-id"}}}`

### txt_input_sensor
value Number. Read Button I1 - Select sensor type and read input value (button/light gate returns 0 or 1, ultrasonic returns distance in cm)
fields: INPUT = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8; SENSOR_TYPE = BUTTON | GATE | ULTRASONIC
`{"type":"txt_input_sensor","fields":{"SENSOR_TYPE":"BUTTON","INPUT":"1"}}`

### txt_motor_speed
statement. Output M1 Motor forward set speed 512 - Select an M port and component, then set motor speed or lamp brightness (0 to 512)
inputs: SPEED (value Number)
fields: COMPONENT = LAMP | MOTOR; DIRECTION = BACKWARD | FORWARD; MOTOR = 1 | 2 | 3 | 4
`{"type":"txt_motor_speed","fields":{"COMPONENT":"MOTOR","MOTOR":"1","DIRECTION":"FORWARD"},"inputs":{"SPEED":{"shadow":{"type":"math_number","fields":{"NUM":512}}}}}`

### txt_motor_stop
statement. Stop output M1 - Stop the selected M port output
fields: MOTOR = 1 | 2 | 3 | 4
`{"type":"txt_motor_stop","fields":{"MOTOR":"1"}}`

### txt_output
statement. Output O1 set ON - Set output on or off
fields: OUTPUT = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8; STATE = OFF | ON
`{"type":"txt_output","fields":{"OUTPUT":"1","STATE":"ON"}}`

### txt_process
root. TXT Process: ? - Define one TXT process. The name is optional and only used for display or diagnostics.
inputs: DO (statements)
`{"type":"txt_process","fields":{"NAME":""}}`

### txt_setup
root. TXT Setup ? - Initialize the TXT Controller once and prepare shared hardware resources for all TXT processes.
inputs: DO (statements)
`{"type":"txt_setup"}`

### txt_stop_all
statement. Stop all motors and outputs - Stop all motors and turn off all outputs
`{"type":"txt_stop_all"}`

### txt_virtual_button_state
value Number. read virtual button Create a button first - Returns 1 while the selected virtual button is pressed, otherwise 0.
fields: BUTTON_ID = __none__
`{"type":"txt_virtual_button_state","fields":{"BUTTON_ID":"__none__"}}`

### txt_wait
statement. Wait ? ms - Wait for the specified number of milliseconds
inputs: MS (value Number)
`{"type":"txt_wait","inputs":{"MS":{"shadow":{"type":"math_number","fields":{"NUM":1000}}}}}`

### variables_set
statement. set item to ? - Sets this variable to be equal to the input.
inputs: VALUE (value)
`{"type":"variables_set","fields":{"VAR":{"id":"your-variable-id"}}}`

### arduino_function
root. Create Function myFunction : ?
inputs: STACK (statements)
`{"type":"arduino_function","extraState":{"version":1,"arguments":[],"argumentTypes":[]},"fields":{"NAME":"myFunction"}}`

### arduino_function_call
statement. Call myFunction - Call a custom function
`{"type":"arduino_function_call","extraState":{"version":1,"name":"myFunction","arguments":[],"argumentTypes":[]}}`

### controls_if
statement. if ? then ? - If a value is true, then do some statements.
inputs: DO0 (statements), IF0 (value Boolean)
`{"type":"controls_if"}`

### logic_boolean
value Boolean. true - Returns either true or false.
fields: BOOL = FALSE | TRUE
`{"type":"logic_boolean","fields":{"BOOL":"TRUE"}}`

### logic_compare
value Boolean. ? = ? - Return true if both inputs equal each other.
inputs: A (value), B (value)
fields: OP = EQ | GT | GTE | LT | LTE | NEQ
`{"type":"logic_compare","fields":{"OP":"EQ"}}`

### logic_negate
value Boolean. not ? - Returns true if the input is false. Returns false if the input is true.
inputs: BOOL (value Boolean)
`{"type":"logic_negate"}`

### logic_operation
value Boolean. ? and ? - Return true if both inputs are true.
inputs: A (value Boolean), B (value Boolean)
fields: OP = AND | OR
`{"type":"logic_operation","fields":{"OP":"AND"}}`

### logic_ternary
value. test ? if true ? if false ? - Check the condition in 'test'. If the condition is true, returns the 'if true' value; otherwise returns the 'if false' value.
inputs: ELSE (value), IF (value Boolean), THEN (value)
`{"type":"logic_ternary"}`

### controls_duration
statement. Repeat for time 1000 milliseconds do ? - Repeat the blocks inside for the specified time
inputs: DO (statements), DURATION (value Number)
`{"type":"controls_duration","inputs":{"DURATION":{"shadow":{"type":"math_number","fields":{"NUM":1000}}}}}`

### controls_for
statement. count with i from ? to ? by ? do ? - Count from the start number to the end number by the specified interval.
inputs: BY (value Number), DO (statements), FROM (value Number), TO (value Number)
`{"type":"controls_for","fields":{"VAR":{"id":"your-variable-id"}},"inputs":{"FROM":{"shadow":{"type":"math_number","fields":{"NUM":1}}},"TO":{"shadow":{"type":"math_number","fields":{"NUM":10}}},"BY":{"shadow":{"type":"math_number","fields":{"NUM":1}}}}}`

### controls_forEach
statement. for each item i in list ? do ? - For each item in a list, set the variable 'i' to the item, and then do some statements.
inputs: DO (statements), LIST (value Array)
`{"type":"controls_forEach","fields":{"VAR":{"id":"your-variable-id"}}}`

### controls_forever
statement. repeat forever ? - Keep repeating the blocks inside until the program stops.
inputs: DO (statements)
`{"type":"controls_forever"}`

### controls_repeat_ext
statement. repeat ? times do ? - Repeat some statements several times.
inputs: DO (statements), TIMES (value Number)
`{"type":"controls_repeat_ext","inputs":{"TIMES":{"shadow":{"type":"math_number","fields":{"NUM":10}}}}}`

### controls_whileUntil
statement. repeat while ? do ? - While a value is true, then do some statements.
inputs: BOOL (value Boolean), DO (statements)
fields: MODE = UNTIL | WHILE
`{"type":"controls_whileUntil","fields":{"MODE":"WHILE"}}`

### singular_flow_statements
statement. break out of loop - Break out of the loop or continue with the next iteration.
fields: FLOW = BREAK | CONTINUE
`{"type":"singular_flow_statements","fields":{"FLOW":"BREAK"}}`

### math_arithmetic
value Number. ? + ? - Return the sum of the two numbers.
inputs: A (value Number), B (value Number)
fields: OP = ADD | DIVIDE | MINUS | MULTIPLY | POWER
`{"type":"math_arithmetic","fields":{"OP":"ADD"},"inputs":{"A":{"shadow":{"type":"math_number","fields":{"NUM":1}}},"B":{"shadow":{"type":"math_number","fields":{"NUM":1}}}}}`

### math_constrain
value Number. constrain ? low ? high ? - Constrain a number to be between the specified limits (inclusive).
inputs: HIGH (value Number), LOW (value Number), VALUE (value Number)
`{"type":"math_constrain","inputs":{"VALUE":{"shadow":{"type":"math_number","fields":{"NUM":50}}},"LOW":{"shadow":{"type":"math_number","fields":{"NUM":1}}},"HIGH":{"shadow":{"type":"math_number","fields":{"NUM":100}}}}}`

### math_map
value Number. map ? (? , ? → ? , ?) - Re-maps a number from one range to another. For example, map(value, 0, 1023, 0, 255) will scale an analog input to 8-bit PWM output.
inputs: FROM_HIGH (value Number), FROM_LOW (value Number), TO_HIGH (value Number), TO_LOW (value Number), VALUE (value Number)
`{"type":"math_map","inputs":{"VALUE":{"shadow":{"type":"math_number","fields":{"NUM":512}}},"FROM_LOW":{"shadow":{"type":"math_number","fields":{"NUM":0}}},"FROM_HIGH":{"shadow":{"type":"math_number","fields":{"NUM":1023}}},"TO_LOW":{"shadow":{"type":"math_number","fields":{"NUM":0}}},"TO_HIGH":{"shadow":{"type":"math_number","fields":{"NUM":255}}}}}`

### math_modulo
value Number. remainder of ? ÷ ? - Return the remainder from dividing the two numbers.
inputs: DIVIDEND (value Number), DIVISOR (value Number)
`{"type":"math_modulo","inputs":{"DIVIDEND":{"shadow":{"type":"math_number","fields":{"NUM":64}}},"DIVISOR":{"shadow":{"type":"math_number","fields":{"NUM":10}}}}}`

### math_random_float
value Number. random fraction - Return a random fraction between 0.0 (inclusive) and 1.0 (exclusive).
`{"type":"math_random_float"}`

### math_random_int
value Number. random integer from ? to ? - Return a random integer between the two specified limits, inclusive.
inputs: FROM (value Number), TO (value Number)
`{"type":"math_random_int","inputs":{"FROM":{"shadow":{"type":"math_number","fields":{"NUM":1}}},"TO":{"shadow":{"type":"math_number","fields":{"NUM":100}}}}}`

### math_round
value Number. round ? - Round a number up or down.
inputs: NUM (value Number)
fields: OP = ROUND | ROUNDDOWN | ROUNDUP
`{"type":"math_round","fields":{"OP":"ROUND"},"inputs":{"NUM":{"shadow":{"type":"math_number","fields":{"NUM":3.1}}}}}`

### math_single
value Number. square root ? - Return the square root of a number.
inputs: NUM (value Number)
fields: OP = ABS | EXP | LN | LOG10 | NEG | POW10 | ROOT
`{"type":"math_single","fields":{"OP":"ROOT"},"inputs":{"NUM":{"shadow":{"type":"math_number","fields":{"NUM":9}}}}}`

### text_join
value String. create text with ? ? - Create a piece of text by joining together any number of items.
inputs: ADD0 (value), ADD1 (value)
`{"type":"text_join","extraState":{"itemCount":2}}`

### text_print
statement. print ? true newline - Show text in the serial monitor
inputs: TEXT (value)
`{"type":"text_print","fields":{"NEW_LINE":true},"inputs":{"TEXT":{"shadow":{"type":"text","fields":{"TEXT":"abc"}}}}}`

### text_to_number
value Number. Text to Number ? Integer - Convert text to number (invalid input returns 0)
inputs: TEXT (value String)
fields: TYPE = FLOAT | INT
`{"type":"text_to_number","fields":{"TYPE":"INT"},"inputs":{"TEXT":{"shadow":{"type":"text","fields":{"TEXT":"123"}}}}}`

### to_string
value String. To String ? - Convert number or boolean to string
inputs: VALUE (value Number|Boolean)
`{"type":"to_string","inputs":{"VALUE":{"shadow":{"type":"math_number","fields":{"NUM":123}}}}}`

## More blocks

Their JSON is in [txt-more.md](txt-more.md): lists_create_with, lists_getIndex, lists_getSublist, lists_indexOf, lists_isEmpty, lists_length, lists_repeat, lists_reverse, lists_setIndex, lists_sort, lists_split, logic_null, math_atan2, math_constant, math_number_property, math_on_list, math_trig, text_append, text_charAt, text_count, text_getSubstring, text_indexOf, text_isEmpty, text_length, text_prompt_ext, text_reverse
